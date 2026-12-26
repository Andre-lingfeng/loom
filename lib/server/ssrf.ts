// Check the addresses used to establish the socket, without a second lookup.
import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch, type Response } from "undici";

const restricted = new BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const)
  restricted.addSubnet(ip, bits, "ipv4");
const unicast = new BlockList();
unicast.addSubnet("2000::", 3, "ipv6");
for (const [ip, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  restricted.addSubnet(ip, bits, "ipv6");

export function isPrivateAddress(ip: string) {
  const host = ip.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  if (family === 4) return restricted.check(host, "ipv4");
  return family !== 6 || !unicast.check(host, "ipv6") || restricted.check(host, "ipv6");
}
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address)))
      return callback(new Error("链接没有可用的公网地址"), "");
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};
export function assertPublicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw Error("链接格式不正确");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw Error("只支持不含登录信息的 HTTP 或 HTTPS 地址");
  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (
    !host ||
    /(^|\.)(localhost|local|internal)$/.test(host) ||
    (isIP(host) && isPrivateAddress(host))
  )
    throw Error("请使用公网地址");
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port))
    throw Error("此端口不能用于网页或模型请求");
  return url;
}
export const publicConnections = new Agent({
  connect: { lookup: publicLookup, timeout: 10000 },
  connections: 4,
  maxResponseSize: 8 * 1024 * 1024,
});

// Only public, unauthenticated GET requests can follow a Location header.
export async function safeFetch(
  raw: string,
  init: { signal: AbortSignal; headers: { "user-agent": string; accept: string } },
  maxHops = 3,
): Promise<Response> {
  let current = assertPublicUrl(raw);
  for (let hops = 0; ; hops++) {
    const res = await fetch(current, {
      method: "GET",
      headers: { "user-agent": init.headers["user-agent"], accept: init.headers.accept },
      signal: init.signal,
      dispatcher: publicConnections,
      redirect: "manual",
    });
    if (res.status < 300 || res.status >= 400) return res;
    const location = res.headers.get("location");
    await res.body?.cancel();
    if (!location || hops >= maxHops) throw Error("请使用网页最终地址");
    current = assertPublicUrl(new URL(location, current).href);
  }
}
export async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let bytes = 0,
    text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw Error("网页过大，请手动粘贴正文");
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
