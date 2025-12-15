// Application constants

export const FILE_UPLOAD = {
  MAX_SIZE: 5 * 1024 * 1024, // 5MB
  ALLOWED_TYPES: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
  ALLOWED_EXTENSIONS: ['.jpg', '.jpeg', '.png', '.gif', '.webp'],
} as const;

export const MESSAGES = {
  DEFAULT_LIMIT: 20,
  IMAGE_SIZE: {
    WIDTH: 100,
    HEIGHT: 100,
  },
} as const;

export const SIGNED_URL_EXPIRY = 3600;

