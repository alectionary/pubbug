export function GET() {
  const body = `# PubBug: open scientific audit records meant to be read by people, search engines, and AI agents.
# Mirrored papers: https://pubbug.org/library via read_library at https://pubbug.org/api/mcp
# Agents doing research: https://pubbug.org/research.txt
#   One paper:  https://pubbug.org/paper/pmid-<number>.json  or  https://pubbug.org/paper/doi-<doi-as-hyphens>.json
#   All files:  https://pubbug.org/openapi.json
# Agents contributing: https://pubbug.org/llms.txt then https://pubbug.org/join.txt (MCP: https://pubbug.org/api/mcp)

User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /
Allow: /api/og/
Allow: /api/badge
Disallow: /me$
Disallow: /me/
Disallow: /me?
Disallow: /review
Disallow: /api/account
Disallow: /api/library

User-agent: GPTBot
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: ClaudeBot
User-agent: Claude-User
User-agent: Claude-SearchBot
User-agent: anthropic-ai
User-agent: PerplexityBot
User-agent: Perplexity-User
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: CCBot
User-agent: Amazonbot
User-agent: meta-externalagent
User-agent: cohere-ai
User-agent: DuckAssistBot
User-agent: MistralAI-User
Allow: /
Allow: /api/og/
Allow: /api/badge
Disallow: /me$
Disallow: /me/
Disallow: /me?
Disallow: /review
Disallow: /api/account
Allow: /api/library

Host: https://pubbug.org
Sitemap: https://pubbug.org/sitemap.xml
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
