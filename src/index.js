require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const express = require('express');
const cors = require('cors');
const { paymentMiddleware, x402ResourceServer } = require('@x402/express');
const { bazaarResourceServerExtension } = require('@x402/extensions');
const { ExactEvmScheme } = require('@x402/evm/exact/server');
const { UptoEvmScheme } = require('@x402/evm/upto/server');
const { HTTPFacilitatorClient } = require('@x402/core/server');

const pubmedRouter = require('./routes/pubmed');
const arxivRouter = require('./routes/arxiv');
const citationsRouter = require('./routes/citations');
const mcpRouter = require('./routes/mcp');
const openalexRouter = require('./routes/openalex');
const authorsRouter = require('./routes/authors');
const institutionsRouter = require('./routes/institutions');

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3016;
const PAY_TO = process.env.PAY_TO_ADDRESS || '0x24FAcafEB49b4e3FACF0B3e69604A2F4640c9bf2';
const X402_NETWORK = process.env.X402_NETWORK || 'eip155:8453';
const FACILITATOR_URL = process.env.FACILITATOR_URL || 'https://x402.org/facilitator';

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'agentresearch', port: PORT }));
app.get('/.well-known/oauth-protected-resource', (req, res) => {
  res.json({ resource: 'https://research.memoryapi.org/mcp', authorization_servers: [], bearer_methods_supported: [], resource_documentation: 'https://memoryapi.org' });
});
app.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.status(404).json({ error: 'No OAuth required.' });
});

app.get('/openapi.json', (req, res) => res.sendFile(require('path').join(__dirname, 'openapi.json')));

app.use('/mcp', mcpRouter);

try {
  const { createFacilitatorConfig } = require('@coinbase/x402');
  const rawConfig = createFacilitatorConfig(process.env.CDP_API_KEY_NAME, process.env.CDP_API_KEY_PRIVATE_KEY);
  const facilitatorClient = new HTTPFacilitatorClient({ url: rawConfig.url, createAuthHeaders: rawConfig.createAuthHeaders });
  const x402Server = new x402ResourceServer(facilitatorClient)
    .register(X402_NETWORK, new ExactEvmScheme())
    .register(X402_NETWORK, new UptoEvmScheme())
    .registerExtension(bazaarResourceServerExtension);

  app.use(paymentMiddleware(
    {
      'GET /x402/research/pubmed': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }, { scheme: 'upto', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Search PubMed biomedical literature (NIH). Filter by query, limit, and sort order.',
        extensions: { bazaar: { info: {
          description: 'Search PubMed biomedical literature database (NIH). Returns peer-reviewed articles with titles, authors, journals, publication dates, and DOIs.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'cancer immunotherapy', limit: '10', sort: 'relevance' },
            schema: { properties: {
              q: { type: 'string', description: 'Search query (e.g. "COVID-19 vaccines", "CRISPR")' },
              limit: { type: 'string', description: 'Number of results (max 20, default 10)' },
              sort: { type: 'string', description: 'Sort: relevance or date' }
            }, required: ['q'] }
          },
          output: { example: { success: true, query: 'cancer immunotherapy', count: 10, total_found: 98432, articles: [{ pmid: '38712345', title: 'CAR-T cell therapy advances', authors: ['Smith J', 'Doe A'], journal: 'Nature Medicine', pub_date: '2024 Jan', abstract_url: 'https://pubmed.ncbi.nlm.nih.gov/38712345', doi: '10.1038/nm.12345' }], source: 'PubMed / NIH' } }
        }}}
      },

      'GET /x402/research/arxiv': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }, { scheme: 'upto', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Search arXiv preprints for CS, AI, physics, math, and more.',
        extensions: { bazaar: { info: {
          description: 'Search arXiv.org preprint server for cutting-edge research papers. Best for AI/ML, computer science, physics, mathematics, and quantitative biology.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'large language models', category: 'cs', limit: '10' },
            schema: { properties: {
              q: { type: 'string', description: 'Search query (e.g. "transformer architecture", "quantum computing")' },
              category: { type: 'string', description: 'arXiv category: cs, physics, math, q-bio, stat, econ' },
              limit: { type: 'string', description: 'Number of results (max 20, default 10)' }
            }, required: ['q'] }
          },
          output: { example: { success: true, query: 'large language models', count: 10, papers: [{ arxiv_id: '2401.12345', title: 'Attention Is All You Need (revisited)', summary: 'We propose...', authors: ['Vaswani A'], published: '2024-01-15T00:00:00Z', category: 'cs.CL', url: 'https://arxiv.org/abs/2401.12345' }], source: 'arXiv.org' } }
        }}}
      },

      'GET /x402/research/openalex': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }, { scheme: 'upto', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Search 250M+ scholarly works via OpenAlex. Filter by keyword, topic, year, and sort by citations or recency.',
        extensions: { bazaar: { info: {
          description: 'Search OpenAlex\'s database of 250M+ scholarly works. Returns titles, authors, journals, DOIs, citation counts, and open-access status.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'machine learning', limit: '10', sort: 'cited' },
            schema: { properties: {
              q: { type: 'string', description: 'Keyword search query' },
              topic: { type: 'string', description: 'Topic-based search (overrides q)' },
              limit: { type: 'string', description: 'Number of results (max 25, default 10)' },
              year_from: { type: 'string', description: 'Filter results from this year onwards' },
              sort: { type: 'string', description: 'Sort order: cited (default) or recent' }
            } }
          },
          output: { example: { success: true, query: 'machine learning', total: 4200000, count: 10, results: [{ id: 'https://openalex.org/W2741809807', title: 'Attention Is All You Need', year: 2017, cited_by_count: 80000, authors: ['Vaswani A'], journal: 'Advances in Neural Information Processing Systems', open_access: true }], source: 'OpenAlex (https://openalex.org)' } }
        }}}
      },

      'GET /x402/research/authors': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }, { scheme: 'upto', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Look up researcher and scientist profiles from OpenAlex. Filter by name and institution.',
        extensions: { bazaar: { info: {
          description: 'Researcher profiles from OpenAlex. Returns h-index, citation counts, works count, institution, ORCID, and top research topics.',
          input: { type: 'http', method: 'GET',
            queryParams: { name: 'Jennifer Doudna', limit: '5' },
            schema: { properties: {
              name: { type: 'string', description: 'Researcher name (default: Jennifer Doudna)' },
              limit: { type: 'string', description: 'Number of results (max 20, default 5)' },
              institution: { type: 'string', description: 'Filter by institution name' }
            } }
          },
          output: { example: { success: true, query: 'Jennifer Doudna', count: 1, authors: [{ name: 'Jennifer A. Doudna', works_count: 320, cited_by_count: 120000, h_index: 95, institution: 'University of California, Berkeley', top_topics: ['CRISPR', 'Genome Editing', 'RNA'] }], source: 'OpenAlex' } }
        }}}
      },

      'GET /x402/research/institutions': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }, { scheme: 'upto', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Look up research institution profiles combining OpenAlex and HipoLabs data.',
        extensions: { bazaar: { info: {
          description: 'Research institution profiles from OpenAlex + HipoLabs. Returns works count, citation counts, top research fields, and website.',
          input: { type: 'http', method: 'GET',
            queryParams: { name: 'MIT', limit: '5' },
            schema: { properties: {
              name: { type: 'string', description: 'Institution name (default: MIT)' },
              limit: { type: 'string', description: 'Number of results (max 25, default 5)' },
              country: { type: 'string', description: 'Filter by 2-letter country code (e.g. US, GB, DE)' }
            } }
          },
          output: { example: { success: true, query: 'MIT', count: 1, institutions: [{ name: 'Massachusetts Institute of Technology', country: 'US', type: 'education', works_count: 250000, cited_by_count: 18000000, top_fields: ['Computer Science', 'Physics', 'Engineering'], website: 'https://web.mit.edu/' }], source: 'OpenAlex + HipoLabs' } }
        }}}
      },

      'GET /x402/research/citations': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }, { scheme: 'upto', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'Get paper citations and metadata via Crossref. Search by topic or look up by DOI.',
        extensions: { bazaar: { info: {
          description: 'Paper citation counts and metadata via Crossref. Search by topic or look up a specific paper by DOI. Returns citation counts, authors, publisher, and subject areas.',
          input: { type: 'http', method: 'GET',
            queryParams: { q: 'machine learning', limit: '10' },
            schema: { properties: {
              q: { type: 'string', description: 'Search query for papers' },
              doi: { type: 'string', description: 'Specific DOI to look up (e.g. "10.1038/nature12373")' },
              limit: { type: 'string', description: 'Number of results (max 20, default 10)' },
              type: { type: 'string', description: 'Filter: journal-article, book-chapter, proceedings-article' }
            } }
          },
          output: { example: { success: true, query: 'machine learning', count: 10, papers: [{ doi: '10.1038/s41586-021-03819-2', title: 'Highly accurate protein structure prediction with AlphaFold', authors: ['Jumper J', 'Evans R'], published_year: 2021, citation_count: 22000, subjects: ['Structural Biology'], publisher: 'Nature', url: 'https://doi.org/10.1038/s41586-021-03819-2' }], source: 'Crossref' } }
        }}}
      }
    },
    x402Server,
    { afterSettle: (req, res, next, s) => { const e = s?.extensionResponses; if (e) console.log('[CDP] EXTENSION-RESPONSES:', JSON.stringify(e)); next(); } },
    null, true
  ));

  console.log('✅ x402 payment middleware registered');
} catch (err) {
  console.warn('⚠️  x402 middleware skipped:', err.message);
}

app.use('/x402/research/pubmed', pubmedRouter);
app.use('/x402/research/arxiv', arxivRouter);
app.use('/x402/research/citations', citationsRouter);
app.use('/x402/research/openalex', openalexRouter);
app.use('/x402/research/authors', authorsRouter);
app.use('/x402/research/institutions', institutionsRouter);

app.listen(PORT, () => console.log(`AgentResearch running on port ${PORT}`));
