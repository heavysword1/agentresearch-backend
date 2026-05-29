const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });
const CROSSREF_BASE = 'https://api.crossref.org';

function formatWork(item) {
  const doi = item.DOI || '';
  const titleArr = item.title || [];
  const title = Array.isArray(titleArr) ? titleArr[0] || '' : titleArr;
  const authors = (item.author || []).map(a => [a.given, a.family].filter(Boolean).join(' '));
  const pubYear = item.published?.['date-parts']?.[0]?.[0] || null;
  const subjects = item.subject || [];
  return {
    doi,
    title,
    authors,
    published_year: pubYear,
    citation_count: item['is-referenced-by-count'] || 0,
    subjects,
    publisher: item.publisher || '',
    url: doi ? `https://doi.org/${doi}` : ''
  };
}

router.get('/', async (req, res) => {
  const q = req.query.q || 'machine learning';
  const doi = req.query.doi || '';
  const limit = Math.min(parseInt(req.query.limit) || 10, 20);
  const type = req.query.type || '';

  // DOI lookup
  if (doi) {
    const cacheKey = `crossref:doi:${doi}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);
    try {
      const { data } = await axios.get(`${CROSSREF_BASE}/works/${encodeURIComponent(doi)}`, { timeout: 15000 });
      const paper = formatWork(data.message || {});
      const result = { success: true, query: doi, count: 1, papers: [paper], source: 'Crossref' };
      cache.set(cacheKey, result);
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  const cacheKey = `crossref:${q}:${limit}:${type}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const params = {
      query: q,
      rows: limit,
      sort: 'relevance',
      select: 'DOI,title,author,published,is-referenced-by-count,subject,publisher'
    };
    if (type) params['filter'] = `type:${type}`;

    const { data } = await axios.get(`${CROSSREF_BASE}/works`, { params, timeout: 15000 });
    const items = data.message?.items || [];
    const papers = items.map(formatWork);
    const result = { success: true, query: q, count: papers.length, papers, source: 'Crossref' };
    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
