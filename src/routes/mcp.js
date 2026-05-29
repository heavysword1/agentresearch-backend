const express = require('express');
const axios = require('axios');
const router = express.Router();

const PUBMED_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const CROSSREF_BASE = 'https://api.crossref.org';

const TOOLS = [
  {
    name: 'search_pubmed',
    description: 'Search PubMed biomedical literature database (NIH). Returns articles with titles, authors, journals, and links.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search query (e.g. "COVID-19 vaccines", "CRISPR gene editing")' },
        limit: { type: 'number', description: 'Number of results (max 20, default 10)', default: 10 },
        sort: { type: 'string', description: 'Sort order: relevance or date', default: 'relevance' }
      },
      required: ['q']
    }
  },
  {
    name: 'search_arxiv',
    description: 'Search arXiv preprint server for scientific papers. Best for CS, physics, math, and AI research.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search query (e.g. "transformer architecture", "quantum computing")' },
        category: { type: 'string', description: 'arXiv category: cs, physics, math, q-bio, stat, econ' },
        limit: { type: 'number', description: 'Number of results (max 20, default 10)', default: 10 }
      },
      required: ['q']
    }
  },
  {
    name: 'get_citations',
    description: 'Get paper citations and metadata via Crossref. Look up by DOI or search by topic.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search query for papers' },
        doi: { type: 'string', description: 'Specific DOI to look up (e.g. "10.1038/nature12373")' },
        limit: { type: 'number', description: 'Number of results (max 20, default 10)', default: 10 },
        type: { type: 'string', description: 'Filter by type: journal-article, book-chapter, proceedings-article' }
      }
    }
  }
];

async function executeTool(name, args) {
  switch (name) {
    case 'search_pubmed': {
      const { q, limit = 10, sort = 'relevance' } = args;
      if (!q) throw new Error('q is required');
      const lim = Math.min(limit, 20);
      const sortParam = sort === 'date' ? 'date' : 'relevance';
      const searchRes = await axios.get(`${PUBMED_BASE}/esearch.fcgi`, {
        params: { db: 'pubmed', term: q, retmax: lim, sort: sortParam, retmode: 'json' },
        timeout: 15000
      });
      const searchData = searchRes.data.esearchresult;
      const ids = (searchData.idlist || []).join(',');
      const total_found = parseInt(searchData.count) || 0;
      if (!ids) return { success: true, query: q, count: 0, total_found, articles: [], source: 'PubMed / NIH' };
      const summaryRes = await axios.get(`${PUBMED_BASE}/esummary.fcgi`, {
        params: { db: 'pubmed', id: ids, retmode: 'json' }, timeout: 15000
      });
      const summaryData = summaryRes.data.result || {};
      const articles = (searchData.idlist || []).map(pmid => {
        const art = summaryData[pmid] || {};
        const doi = (art.articleids || []).find(a => a.idtype === 'doi');
        return {
          pmid,
          title: art.title || '',
          authors: (art.authors || []).map(a => a.name).filter(Boolean),
          journal: art.source || '',
          pub_date: art.pubdate || '',
          abstract_url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}`,
          doi: doi ? doi.value : null
        };
      });
      return { success: true, query: q, count: articles.length, total_found, articles, source: 'PubMed / NIH' };
    }

    case 'search_arxiv': {
      const { q, category = '', limit = 10 } = args;
      if (!q) throw new Error('q is required');
      const lim = Math.min(limit, 20);
      let search_query = `all:${q}`;
      if (category) search_query += `+OR+cat:${category}`;
      const response = await axios.get('https://export.arxiv.org/api/query', {
        params: { search_query, start: 0, max_results: lim, sortBy: 'relevance' },
        timeout: 15000
      });
      const xml = response.data;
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
        const publishedMatch = block.match(/<published>([\s\S]*?)<\/published>/);
        const published = publishedMatch ? publishedMatch[1].trim() : '';
        const authorRegex = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g;
        const authors = [];
        let aMatch;
        while ((aMatch = authorRegex.exec(block)) !== null) authors.push(aMatch[1].trim());
        const catMatch = block.match(/<arxiv:primary_category[^>]*term="([^"]+)"/);
        papers.push({ id: rawId, arxiv_id, title, summary: fullSummary.slice(0, 300), authors, published, category: catMatch ? catMatch[1] : '', url: `https://arxiv.org/abs/${arxiv_id}` });
      }
      return { success: true, query: q, count: papers.length, papers, source: 'arXiv.org' };
    }

    case 'get_citations': {
      const { q, doi, limit = 10, type = '' } = args;
      if (!q && !doi) throw new Error('q or doi is required');
      const formatWork = item => {
        const titleArr = item.title || [];
        return {
          doi: item.DOI || '',
          title: Array.isArray(titleArr) ? titleArr[0] || '' : titleArr,
          authors: (item.author || []).map(a => [a.given, a.family].filter(Boolean).join(' ')),
          published_year: item.published?.['date-parts']?.[0]?.[0] || null,
          citation_count: item['is-referenced-by-count'] || 0,
          subjects: item.subject || [],
          publisher: item.publisher || '',
          url: item.DOI ? `https://doi.org/${item.DOI}` : ''
        };
      };
      if (doi) {
        const { data } = await axios.get(`${CROSSREF_BASE}/works/${encodeURIComponent(doi)}`, { timeout: 15000 });
        return { success: true, query: doi, count: 1, papers: [formatWork(data.message || {})], source: 'Crossref' };
      }
      const lim = Math.min(limit, 20);
      const params = { query: q, rows: lim, sort: 'relevance', select: 'DOI,title,author,published,is-referenced-by-count,subject,publisher' };
      if (type) params['filter'] = `type:${type}`;
      const { data } = await axios.get(`${CROSSREF_BASE}/works`, { params, timeout: 15000 });
      const papers = (data.message?.items || []).map(formatWork);
      return { success: true, query: q, count: papers.length, papers, source: 'Crossref' };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

router.get('/', (req, res) => {
  res.json({ name: 'AgentResearch', version: '1.0.0', transport: 'http', protocol: 'mcp', tools: TOOLS.map(t => t.name) });
});

router.post('/', async (req, res) => {
  const { method, params, id } = req.body;
  try {
    let result;
    switch (method) {
      case 'initialize':
        result = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'AgentResearch', version: '1.0.0' } };
        break;
      case 'tools/list':
        result = { tools: TOOLS };
        break;
      case 'tools/call': {
        const { name, arguments: args = {} } = params;
        const toolResult = await executeTool(name, args);
        result = { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] };
        break;
      }
      default:
        return res.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    }
    res.json({ jsonrpc: '2.0', id, result });
  } catch (err) {
    res.json({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
  }
});

module.exports = router;
