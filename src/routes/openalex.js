const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });
const OPENALEX_BASE = 'https://api.openalex.org/works';
const UA = 'AgentResearch/1.0 (contact@memoryapi.org)';

router.get('/', async (req, res) => {
  const q = req.query.topic || req.query.q || 'machine learning';
  const limit = Math.min(parseInt(req.query.limit) || 10, 25);
  const year_from = req.query.year_from ? parseInt(req.query.year_from) : null;
  const sort = req.query.sort === 'recent' ? 'publication_year:desc' : 'cited_by_count:desc';

  const cacheKey = `openalex:${q}:${limit}:${year_from}:${sort}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const params = {
      'per-page': limit,
      select: 'id,title,publication_year,cited_by_count,authorships,primary_location,open_access,concepts,doi',
      sort
    };
    if (req.query.topic) {
      params.search = q;
    } else {
      params.search = q;
    }
    if (year_from) {
      params.filter = `publication_year:>${year_from - 1}`;
    }

    const response = await axios.get(OPENALEX_BASE, {
      params,
      headers: { 'User-Agent': UA },
      timeout: 15000
    });

    const data = response.data;
    const total = data.meta?.count || 0;

    const results = (data.results || []).map(work => {
      const authors = (work.authorships || [])
        .slice(0, 3)
        .map(a => a.author?.display_name)
        .filter(Boolean);
      return {
        id: work.id,
        title: work.title,
        year: work.publication_year,
        doi: work.doi,
        cited_by_count: work.cited_by_count,
        authors,
        journal: work.primary_location?.source?.display_name || null,
        open_access: work.open_access?.is_oa || false,
        url: work.primary_location?.landing_page_url || null
      };
    });

    const result = {
      success: true,
      query: q,
      total,
      count: results.length,
      results,
      source: 'OpenAlex (https://openalex.org)'
    };
    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
