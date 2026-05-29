const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 86400 });
const OPENALEX_INST = 'https://api.openalex.org/institutions';
const HIPOLABS = 'http://universities.hipolabs.com/search';
const UA = 'AgentResearch/1.0 (contact@memoryapi.org)';

router.get('/', async (req, res) => {
  const name = req.query.name || 'MIT';
  const limit = Math.min(parseInt(req.query.limit) || 5, 25);
  const country = req.query.country || null;

  const cacheKey = `institutions:${name}:${limit}:${country}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    // Fetch from OpenAlex and HipoLabs in parallel
    const openalexParams = {
      search: name,
      'per-page': limit,
      select: 'id,display_name,country_code,type,works_count,cited_by_count,homepage_url,x_concepts'
    };
    if (country) {
      openalexParams.filter = `country_code:${country.toUpperCase()}`;
    }

    const hipolabsParams = { name };
    if (country) hipolabsParams.country = country;

    const [openalexRes, hipolabsRes] = await Promise.allSettled([
      axios.get(OPENALEX_INST, { params: openalexParams, headers: { 'User-Agent': UA }, timeout: 15000 }),
      axios.get(HIPOLABS, { params: hipolabsParams, timeout: 10000 })
    ]);

    const openalexData = openalexRes.status === 'fulfilled' ? (openalexRes.value.data.results || []) : [];
    const hipolabsData = hipolabsRes.status === 'fulfilled' ? (hipolabsRes.value.data || []) : [];

    // Build HipoLabs lookup by name fragment for merging
    const hipoByName = {};
    for (const uni of hipolabsData) {
      const key = (uni.name || '').toLowerCase();
      hipoByName[key] = uni;
    }

    const institutions = openalexData.map(inst => {
      const top_fields = (inst.x_concepts || [])
        .slice(0, 3)
        .map(c => c.display_name)
        .filter(Boolean);

      // Try to find matching HipoLabs entry
      const instNameLower = (inst.display_name || '').toLowerCase();
      let website = inst.homepage_url || null;
      for (const [key, hipo] of Object.entries(hipoByName)) {
        if (key.includes(instNameLower) || instNameLower.includes(key.split(' ')[0])) {
          if (!website && hipo.web_pages && hipo.web_pages[0]) {
            website = hipo.web_pages[0];
          }
          break;
        }
      }

      const rawId = inst.id || '';
      const shortId = rawId.replace('https://openalex.org/', '');

      return {
        name: inst.display_name,
        country: inst.country_code,
        type: inst.type,
        works_count: inst.works_count,
        cited_by_count: inst.cited_by_count,
        top_fields,
        website,
        url: `https://openalex.org/${shortId}`
      };
    });

    const result = {
      success: true,
      query: name,
      count: institutions.length,
      institutions,
      source: 'OpenAlex + HipoLabs'
    };
    cache.set(cacheKey, result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
