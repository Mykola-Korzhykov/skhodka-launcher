const LATEST_ENDPOINT = "/api/public/launcher/latest";

export async function fetchLatestLauncher(request = fetch) {
  const response = await request(LATEST_ENDPOINT, {
    headers: { accept: "application/json" }
  });
  if (!response.ok) {
    throw new Error(`Latest launcher metadata returned HTTP ${response.status}`);
  }

  const metadata = await response.json();
  const url = typeof metadata?.url === "string" ? new URL(metadata.url) : null;
  if (
    typeof metadata?.version !== "string"
    || metadata.platform !== "windows"
    || metadata.arch !== "x86_64"
    || !url
    || !["http:", "https:"].includes(url.protocol)
  ) {
    throw new Error("Latest launcher metadata is invalid");
  }

  return {
    version: metadata.version,
    url: url.toString()
  };
}
