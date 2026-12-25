export function canonicalUrl(value?: string) {
  if (!value) return "";
  try {
    const url = new URL(value);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    return "";
  }
}

// Keep a user's original fragment for local citations. Never send fragments
// (including client-only state) as part of a server-side page request.
export function sourceAddress(value: string) {
  try {
    const address = new URL(value);
    if (["http:", "https:"].includes(address.protocol) && !address.username && !address.password)
      return address.href;
  } catch {}
  throw new Error("请填写不含账号和密码的 http 或 https 网址。");
}
