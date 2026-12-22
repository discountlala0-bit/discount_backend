import { cloudinaryService } from '../services/cloudinary.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// POST /v1/upload (accepts { file: base64/url, folder: 'adibachat/shops' })
export const uploadImage = asyncHandler(async (req, res) => {
  const { file, folder } = req.body;
  if (!file) throw new ApiError(400, 'Image data (base64 or url) is required');

  const result = await cloudinaryService.uploadImage(file, { folder });
  res.json({
    success: true,
    url: result.url,
    publicId: result.publicId,
    isMock: result.isMock,
    message: result.message,
  });
});
