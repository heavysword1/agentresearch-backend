const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });
const PUBMED_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

router.get('/', async (req, res) => {
  const q = req.query.q || 'cancer immunotherapy';
  const limit = Math.min(parseInt(req.query.limit) || 10, 20);
  const sort = req.query.sort === 'date' ? 'date' : 'relevance';

  const cacheKey = `pubmed:${q}:${limit}:${sort}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    // Step 1: esearch
    const searchRes = await axios.get(`${PUBMED_BASE}/esearch.fcgi`, {
      params: { db: 'pubmed', term: q, retmax: limit, sort, retmode: 'json' },
      timeout: 15000
    });
    const searchData = searchRes.data.esearchresult;
    const ids = (searchData.idlist || []).join(',');
    const total_found = parseInt(searchData.count) || 0;

    if (!ids) {
      const result = { success: true, query: q, count: 0, total_found, articles: [], source: 'PubMed / NIH' };
      cache.set(cacheKey, result);
      return res.json(result);
    }

    // Step 2: esummary
    const summaryRes = await axios.get(`${PUBMED_BASE}/esummary.fcgi`, {
      params: { db: 'pubmed', id: ids, retmode: 'json' },
      timeout: 15000
    });
    const summaryData = summaryRes.data.result || {};

    const articles = (searchData.idlist || []).map(pmid => {
      const art = summaryData[pmid] || {};
      const authors = (art.authors || []).map(a => a.name).filter(Boolean);
      const doi = (art.articleids || []).find(a => a.idtype === 'doi');
      return {
        pmid,
        title: art.title || '',
        authors,
        journal: art.source || '',
        pub_date: art.pubdate || '',
        abstract_url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}`,
        doi: doi ? doi.value : null
      };
    });

    const result = { success: true, query: q, count: articles.length, total_found, articles, source: 'PubMed / NIH' };
    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
