import { env } from '../config/env.js';

/**
 * Service to handle Cloudinary Image Uploads.
 * When Cloudinary keys are configured, it uploads to Cloudinary CDN.
 * When not configured, it returns a placeholder or echo URL for development.
 */
class CloudinaryService {
  constructor() {
    this.cloudName = env.cloudinary.cloudName;
    this.defaultFolder = env.cloudinary.folder || 'adibachat';
    this.apiKey = env.cloudinary.apiKey;
    this.apiSecret = env.cloudinary.apiSecret;
    this.isEnabled = env.cloudinary.enabled;
  }

  /**
   * Upload an image (base64 data URI, remote URL, or buffer)
   * @param {string} fileData - Base64 data string (e.g. data:image/png;base64,...) or URL
   * @param {Object} [options]
   * @param {string} [options.folder] - e.g. 'adibachat/shops'
   */
  async uploadImage(fileData, options = {}) {
    const folder = options.folder || `${this.defaultFolder}/uploads`;

    if (this.isEnabled && fileData) {
      try {
        const timestamp = Math.round(Date.now() / 1000);
        // Direct upload to Cloudinary API using signature
        const crypto = await import('node:crypto');
        const params = { folder, format: 'webp', timestamp };
        if (options.publicId) params.public_id = options.publicId;
        const signStr =
          Object.keys(params)
            .sort()
            .map((k) => `${k}=${params[k]}`)
            .join('&') + this.apiSecret;
        const signature = crypto.createHash('sha1').update(signStr).digest('hex');

        const formData = new URLSearchParams();
        formData.append('file', fileData);
        formData.append('api_key', this.apiKey);
        formData.append('timestamp', String(timestamp));
        formData.append('folder', folder);
        formData.append('format', 'webp');
        if (options.publicId) formData.append('public_id', options.publicId);
        formData.append('signature', signature);

        const response = await fetch(
          `https://api.cloudinary.com/v1_1/${this.cloudName}/image/upload`,
          {
            method: 'POST',
            body: formData,
          },
        );

        if (response.ok) {
          const resJson = await response.json();
          return {
            url: resJson.secure_url || resJson.url,
            publicId: resJson.public_id,
            isMock: false,
          };
        } else {
          const errText = await response.text();
          console.warn('[Cloudinary] Upload API error:', response.status, errText);
        }
      } catch (err) {
        console.warn('[Cloudinary] Upload failed, falling back to mock:', err.message);
      }
    }

    // Fallback Mock URL
    // If the input fileData is already a valid HTTP URL, keep it
    if (typeof fileData === 'string' && fileData.startsWith('http')) {
      return {
        url: fileData,
        publicId: `mock_${Date.now()}`,
        isMock: true,
      };
    }

    // Default placeholder
    return {
      url: `https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=800&fm=webp&q=80`,
      publicId: `mock_placeholder_${Date.now()}`,
      isMock: true,
      message: 'Cloudinary credentials not set. Using demo placeholder image.',
    };
  }

  /**
   * Extract Cloudinary public_id from a hosted delivery URL, or null if not
   * a Cloudinary upload URL for this cloud.
   * @param {string} url
   */
  extractPublicId(url) {
    if (!url || typeof url !== 'string') return null;
    try {
      const parsed = new URL(url.trim());
      if (!parsed.hostname.endsWith('cloudinary.com')) return null;
      const marker = '/image/upload/';
      const idx = parsed.pathname.indexOf(marker);
      if (idx === -1) return null;
      let rest = parsed.pathname.slice(idx + marker.length);
      // Skip optional transformation segments before version (`v123456/`)
      const versionMatch = rest.match(/(?:^|\/)(v\d+)\/(.+)$/);
      if (versionMatch) {
        rest = versionMatch[2];
      } else {
        rest = rest.replace(/^(?:[a-z]{1,3}_[^/,]+(?:,[^/]+)*\/)+/i, '');
      }
      // Strip file extension if present
      const dotIdx = rest.lastIndexOf('.');
      const slashIdx = rest.lastIndexOf('/');
      if (dotIdx > slashIdx) {
        rest = rest.slice(0, dotIdx);
      }
      return decodeURIComponent(rest) || null;
    } catch {
      return null;
    }
  }

  /**
   * Delete an uploaded image from Cloudinary by publicId or delivery URL.
   * No-ops cleanly for mock/non-Cloudinary assets.
   * @param {string} publicIdOrUrl
   */
  async deleteImage(publicIdOrUrl) {
    if (!this.isEnabled || !publicIdOrUrl || typeof publicIdOrUrl !== 'string') {
      return { deleted: false, skipped: true };
    }
    const trimmed = publicIdOrUrl.trim();
    if (!trimmed || trimmed.startsWith('mock_')) {
      return { deleted: false, skipped: true };
    }
    const publicId = /^https?:\/\//i.test(trimmed)
      ? this.extractPublicId(trimmed)
      : trimmed;
    if (!publicId || publicId.startsWith('mock_')) {
      return { deleted: false, skipped: true };
    }

    try {
      const timestamp = Math.round(Date.now() / 1000);
      const crypto = await import('node:crypto');
      const params = { invalidate: 'true', public_id: publicId, timestamp };
      const signStr =
        Object.keys(params)
          .sort()
          .map((k) => `${k}=${params[k]}`)
          .join('&') + this.apiSecret;
      const signature = crypto.createHash('sha1').update(signStr).digest('hex');

      const formData = new URLSearchParams();
      formData.append('public_id', publicId);
      formData.append('timestamp', String(timestamp));
      formData.append('invalidate', 'true');
      formData.append('api_key', this.apiKey);
      formData.append('signature', signature);

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${this.cloudName}/image/destroy`,
        {
          method: 'POST',
          body: formData,
        },
      );
      if (response.ok) {
        const resJson = await response.json();
        return {
          deleted: resJson.result === 'ok' || resJson.result === 'not found',
          result: resJson.result,
          publicId,
        };
      }
      const errText = await response.text();
      console.warn('[Cloudinary] Destroy API error:', response.status, errText);
      return { deleted: false, publicId };
    } catch (err) {
      console.warn('[Cloudinary] Destroy failed:', err.message);
      return { deleted: false, publicId };
    }
  }
}

export const cloudinaryService = new CloudinaryService();
