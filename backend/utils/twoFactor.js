/**
 * Two-Factor Authentication (2FA) Service
 * 
 * Использует TOTP (Time-based One-Time Password) алгоритм
 * Совместим с Google Authenticator, Authy, и другими TOTP приложениями
 * 
 * Алгоритм: HMAC-SHA1, 6 цифр, 30 секунд период
 */

const crypto = require('crypto');

// ============================================================================
// CONFIGURATION
// ============================================================================

const TOTP_CONFIG = {
  digits: 6,           // Количество цифр в коде
  period: 30,          // Период в секундах
  algorithm: 'sha1',   // Алгоритм хеширования
  window: 1,           // Окно допустимых кодов (±1 период = 90 секунд)
  issuer: process.env.TWO_FA_ISSUER || 'KotvukAI'
};

// ============================================================================
// BASE32 ENCODING/DECODING
// ============================================================================

const BASE32_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Кодирование в Base32 (для QR кода)
 */
function base32Encode(buffer) {
  let bits = '';
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, '0');
  }
  
  let result = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    result += BASE32_CHARS[parseInt(chunk, 2)];
  }
  
  return result;
}

/**
 * Декодирование из Base32
 */
function base32Decode(str) {
  let bits = '';
  
  for (const char of str.toUpperCase()) {
    if (char === '=') break;
    const val = BASE32_CHARS.indexOf(char);
    if (val === -1) throw new Error(`Invalid Base32 character: ${char}`);
    bits += val.toString(2).padStart(5, '0');
  }
  
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  
  return Buffer.from(bytes);
}

// ============================================================================
// TOTP FUNCTIONS
// ============================================================================

/**
 * Генерация секретного ключа для 2FA
 * @param {number} length - Длина ключа в байтах (по умолчанию 20)
 * @returns {string} Base32-encoded секрет
 */
function generateSecret(length = 20) {
  const buffer = crypto.randomBytes(length);
  return base32Encode(buffer);
}

/**
 * Генерация TOTP кода
 * @param {string} secret - Base32-encoded секрет
 * @param {number} time - Unix timestamp (по умолчанию текущее время)
 * @returns {string} 6-значный код
 */
function generateTOTP(secret, time = Date.now()) {
  const counter = Math.floor(time / 1000 / TOTP_CONFIG.period);
  return generateHOTP(secret, counter);
}

/**
 * Генерация HOTP кода (HMAC-based One-Time Password)
 */
function generateHOTP(secret, counter) {
  const decodedSecret = base32Decode(secret);
  const counterBuffer = Buffer.alloc(8);
  
  // Write counter as 64-bit big-endian integer
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  
  // HMAC calculation
  const hmac = crypto.createHmac(TOTP_CONFIG.algorithm, decodedSecret);
  hmac.update(counterBuffer);
  const hmacResult = hmac.digest();
  
  // Dynamic truncation
  const offset = hmacResult[hmacResult.length - 1] & 0x0f;
  const code = (
    ((hmacResult[offset] & 0x7f) << 24) |
    ((hmacResult[offset + 1] & 0xff) << 16) |
    ((hmacResult[offset + 2] & 0xff) << 8) |
    (hmacResult[offset + 3] & 0xff)
  ) % Math.pow(10, TOTP_CONFIG.digits);
  
  return code.toString().padStart(TOTP_CONFIG.digits, '0');
}

/**
 * Проверка TOTP кода с учётом window
 * @param {string} secret - Base32-encoded секрет
 * @param {string} code - Код от пользователя
 * @param {number} window - Окно допустимых периодов
 * @returns {boolean}
 */
function verifyTOTP(secret, code, window = TOTP_CONFIG.window) {
  if (!secret || !code || code.length !== TOTP_CONFIG.digits) {
    return false;
  }
  
  const time = Date.now();
  const counter = Math.floor(time / 1000 / TOTP_CONFIG.period);
  
  // Проверяем текущий и соседние периоды
  for (let i = -window; i <= window; i++) {
    const expectedCode = generateHOTP(secret, counter + i);
    if (expectedCode === code) {
      return true;
    }
  }
  
  return false;
}

// ============================================================================
// OTPAUTH URL (для QR кода)
// ============================================================================

/**
 * Генерация URL для QR кода (otpauth://)
 * @param {string} email - Email пользователя
 * @param {string} secret - Base32-encoded секрет
 * @returns {string} otpauth URL
 */
function generateOtpAuthUrl(email, secret) {
  const issuer = encodeURIComponent(TOTP_CONFIG.issuer);
  const accountName = encodeURIComponent(email);
  
  const params = new URLSearchParams({
    secret,
    issuer: TOTP_CONFIG.issuer,
    algorithm: TOTP_CONFIG.algorithm.toUpperCase(),
    digits: TOTP_CONFIG.digits.toString(),
    period: TOTP_CONFIG.period.toString()
  });
  
  return `otpauth://totp/${issuer}:${accountName}?${params.toString()}`;
}

// ============================================================================
// BACKUP CODES
// ============================================================================

/**
 * Генерация резервных кодов
 * @param {number} count - Количество кодов
 * @returns {string[]} Массив резервных кодов
 */
function generateBackupCodes(count = 10) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    // Формат: XXXX-XXXX (8 символов)
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${code.slice(0, 4)}-${code.slice(4)}`);
  }
  return codes;
}

/**
 * Хеширование резервного кода для хранения
 */
function hashBackupCode(code) {
  return crypto.createHash('sha256').update(code).digest('hex');
}

/**
 * Проверка резервного кода
 */
function verifyBackupCode(hashedCode, providedCode) {
  const normalizedCode = providedCode.toUpperCase().replace(/[^A-F0-9-]/g, '');
  return hashedCode === hashBackupCode(normalizedCode);
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  // Main functions
  generateSecret,
  generateTOTP,
  verifyTOTP,
  
  // QR code
  generateOtpAuthUrl,
  
  // Backup codes
  generateBackupCodes,
  hashBackupCode,
  verifyBackupCode,
  
  // Config
  TOTP_CONFIG
};
