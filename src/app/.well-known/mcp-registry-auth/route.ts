export function GET() {
  return new Response("v=MCPv1; k=ed25519; p=hpNWjzOFh281jLxyvbOfbcC7rTqqbaIT3NHsOvzLVII=\n", {
    headers: { "Content-Type": "text/plain", "Cache-Control": "public, max-age=300" },
  });
}
