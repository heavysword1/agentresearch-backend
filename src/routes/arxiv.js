const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 1800 });

function parseAtomXML(xml) {
  const papers = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match;
  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];

    const idMatch = block.match(/<id>([\s\S]*?)<\/id>/);
    const rawId = idMatch ? idMatch[1].trim() : '';
    const arxiv_id = rawId.replace('http://arxiv.org/abs/', '').replace('https://arxiv.org/abs/', '').trim();

    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const title = titleMatch ? titleMatch[1].trim().replace(/\s+/g, ' ') : '';

    const summaryMatch = block.match(/<summary>([\s\S]*?)<\/summary>/);
    const fullSummary = summaryMatch ? summaryMatch[1].trim().replace(/\s+/g, ' ') : '';
    const summary = fullSummary.slice(0, 300);

    const publishedMatch = block.match(/<published>([\s\S]*?)<\/published>/);
    const published = publishedMatch ? publishedMatch[1].trim() : '';

    const authorRegex = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g;
    const authors = [];
    let aMatch;
    while ((aMatch = authorRegex.exec(block)) !== null) {
      authors.push(aMatch[1].trim());
    }

    const catMatch = block.match(/<arxiv:primary_category[^>]*term="([^"]+)"/);
    const category = catMatch ? catMatch[1] : '';

    papers.push({
      id: rawId,
      arxiv_id,
      title,
      summary,
      authors,
      published,
      category,
      url: `https://arxiv.org/abs/${arxiv_id}`
    });
  }
  return papers;
}

router.get('/', async (req, res) => {
  const q = req.query.q || 'artificial intelligence';
  const category = req.query.category || '';
  const limit = Math.min(parseInt(req.query.limit) || 10, 20);

  const cacheKey = `arxiv:${q}:${category}:${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    let search_query = `all:${q}`;
    if (category) search_query += `+OR+cat:${category}`;

    const response = await axios.get('https://export.arxiv.org/api/query', {
      params: { search_query, start: 0, max_results: limit, sortBy: 'relevance' },
      timeout: 15000
    });

    const papers = parseAtomXML(response.data);
    const result = { success: true, query: q, count: papers.length, papers, source: 'arXiv.org' };
    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
