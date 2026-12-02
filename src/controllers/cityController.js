import { prisma } from '../../lib/prisma.js';

export const getCities = async (req, res) => {
  try {
    const { status } = req.query;

    const where = {};
    if (status) {
      where.status = status;
    }

    const [cities, booklets] = await Promise.all([
      prisma.city.findMany({
        where,
        orderBy: { name: 'asc' },
      }),
      prisma.booklet.findMany({
        select: { cityId: true, status: true },
        orderBy: [{ popularity: 'asc' }, { createdAt: 'desc' }],
      }),
    ]);

    // Rank each city by the first booklet linked to it, matching the
    // booklets display order (active booklets first, then popularity asc, createdAt desc).
    const cityRankMap = new Map();
    let rank = 0;

    for (const booklet of booklets) {
      if (booklet.status === 'active' && !cityRankMap.has(booklet.cityId)) {
        cityRankMap.set(booklet.cityId, rank++);
      }
    }
    for (const booklet of booklets) {
      if (!cityRankMap.has(booklet.cityId)) {
        cityRankMap.set(booklet.cityId, rank++);
      }
    }

    cities.sort((a, b) => {
      const rankA = cityRankMap.has(a.id) ? cityRankMap.get(a.id) : Number.MAX_SAFE_INTEGER;
      const rankB = cityRankMap.has(b.id) ? cityRankMap.get(b.id) : Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name);
    });

    res.json({ success: true, data: cities });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getCityById = async (req, res) => {
  try {
    const { id } = req.params;

    const city = await prisma.city.findUnique({
      where: { id },
      include: {
        booklets: true,
        addOns: true,
      },
    });

    if (!city) {
      return res.status(404).json({ success: false, error: 'City not found' });
    }

    res.json({ success: true, data: city });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
