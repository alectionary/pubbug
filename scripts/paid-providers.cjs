const fetchOriginal = globalThis.fetch;
const stripe = "https://api.stripe.com/v1/checkout/sessions";
const neon = "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent";
const fixture = process.env.PUBBUG_TEST_PROVIDERS;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(fixture)) throw new Error("Missing local provider fixtures");

globalThis.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input.url ?? String(input);
  if (url === stripe || url === neon) {
    return fetchOriginal(fixture + (url === stripe ? "/stripe" : "/neon"), init);
  }
  if (url.startsWith("https://")) throw new Error("Network disabled in paid review test");
  return fetchOriginal(input, init);
};
