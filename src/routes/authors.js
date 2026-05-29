const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });
const OPENALEX_AUTHORS = 'https://api.openalex.org/authors';
const UA = 'AgentResearch/1.0 (contact@memoryapi.org)';

router.get('/', async (req, res) => {
  const name = req.query.name || 'Jennifer Doudna';
  const limit = Math.min(parseInt(req.query.limit) || 5, 20);
  const institution = req.query.institution || null;

  const cacheKey = `authors:${name}:${limit}:${institution}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const params = {
      search: name,
      'per-page': limit
    };
    if (institution) {
      params.filter = `last_known_institutions.display_name.search:${institution}`;
    }

    const response = await axios.get(OPENALEX_AUTHORS, {
      params,
      headers: { 'User-Agent': UA },
      timeout: 15000
    });

    const data = response.data;

    const authors = (data.results || []).map(author => {
      const inst = (author.last_known_institutions || [])[0];
      const top_topics = (author.x_concepts || [])
        .slice(0, 3)
        .map(c => c.display_name)
        .filter(Boolean);
      const rawId = author.id || '';
      const shortId = rawId.replace('https://openalex.org/', '');
      return {
        id: rawId,
        name: author.display_name,
        orcid: author.orcid || null,
        works_count: author.works_count,
        cited_by_count: author.cited_by_count,
        h_index: author.summary_stats?.h_index || null,
        institution: inst?.display_name || null,
        institution_country: inst?.country_code || null,
        top_topics,
        url: `https://openalex.org/${shortId}`
      };
    });

    const result = {
      success: true,
      query: name,
      count: authors.length,
      authors,
      source: 'OpenAlex'
    };
    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
