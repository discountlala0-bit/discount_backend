import { Category } from '../models/Category.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// GET /v1/categories
export const listCategories = asyncHandler(async (_req, res) => {
  const categories = await Category.find({ visible: true }).sort({ order: 1, createdAt: 1 });
  res.json({ success: true, categories });
});

// GET /v1/categories/:slug
export const getCategoryBySlug = asyncHandler(async (req, res) => {
  const category = await Category.findOne({ slug: req.params.slug.toLowerCase() });
  if (!category) throw new ApiError(404, 'Category not found');
  res.json({ success: true, category });
});

// --- ADMIN ENDPOINTS ---

// GET /v1/admin/categories
export const adminListCategories = asyncHandler(async (_req, res) => {
  const categories = await Category.find({}).sort({ order: 1, createdAt: 1 });
  res.json({ success: true, categories });
});

// POST /v1/admin/categories
export const adminCreateCategory = asyncHandler(async (req, res) => {
  const { title, slug, tint, tagline, iconUrl, iconName, subCategories, visible } = req.body;
  if (!title) throw new ApiError(400, 'Category title is required');

  const finalSlug = (slug || title).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const existing = await Category.findOne({ slug: finalSlug });
  if (existing) throw new ApiError(409, 'Category slug already exists');

  const count = await Category.countDocuments();
  const category = await Category.create({
    slug: finalSlug,
    title,
    tint: tint || '#084387',
    tagline: tagline || '',
    iconUrl: iconUrl || null,
    iconName: iconName || '',
    subCategories: Array.isArray(subCategories) ? subCategories : [],
    visible: visible !== false,
    order: count + 1,
  });

  res.status(201).json({ success: true, category });
});

// PATCH /v1/admin/categories/:id
export const adminUpdateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOne({
    $or: [{ slug: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });
  if (!category) throw new ApiError(404, 'Category not found');

  const { title, tint, tagline, iconUrl, iconName, subCategories, visible, order } = req.body;
  if (title) category.title = title;
  if (tint) category.tint = tint;
  if (tagline !== undefined) category.tagline = tagline;
  if (iconUrl !== undefined) category.iconUrl = iconUrl || null;
  if (iconName !== undefined) category.iconName = iconName || '';
  if (Array.isArray(subCategories)) category.subCategories = subCategories;
  if (visible !== undefined) category.visible = visible;
  if (order !== undefined) category.order = order;

  await category.save();
  res.json({ success: true, category });
});

// DELETE /v1/admin/categories/:id
export const adminDeleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOneAndDelete({
    $or: [{ slug: req.params.id }, { _id: req.params.id.match(/^[0-9a-fA-F]{24}$/) ? req.params.id : null }],
  });
  if (!category) throw new ApiError(404, 'Category not found');
  res.json({ success: true, message: 'Category deleted' });
});
