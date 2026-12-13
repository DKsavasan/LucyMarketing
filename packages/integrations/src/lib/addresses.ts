/** True for anything that is not a public unicast address: private ranges, this machine, link-local, documentation and tunnels to any of them. */
export function isPrivateAddress(ip: string): boolean {
  if (!ip.includes(":")) {
    const [a = 0, b = 0, c = 0] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113);
  }
  const groups = expandIpv6(ip);
  if (!groups) return true;
  const [g0 = 0, g1 = 0] = groups;
  const tail4 = () => isPrivateAddress([groups[6]! >> 8, groups[6]! & 255, groups[7]! >> 8, groups[7]! & 255].join("."));
  if (groups.slice(0, 5).every((g) => g === 0)) return groups[5] === 0xffff ? tail4() : true;
  if (g0 === 0x64 && g1 === 0xff9b) return tail4();
  if (g0 === 0x2002) return isPrivateAddress([g1 >> 8, g1 & 255, groups[2]! >> 8, groups[2]! & 255].join("."));
  // Only 2000::/3 is public unicast. 2001:db8:: is documentation space and 2001:0:: is Teredo.
  return (g0 & 0xe000) !== 0x2000 || (g0 === 0x2001 && (g1 === 0xdb8 || g1 === 0));
}

function expandIpv6(ip: string): number[] | null {
  let text = ip.toLowerCase().split("%")[0]!;
  const v4 = /:(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) { const [a, b, c, d] = v4.slice(1).map(Number) as [number, number, number, number]; text = `${text.slice(0, v4.index)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`; }
  const [left = "", right] = text.split("::");
  const part = (s: string) => (s ? s.split(":").map((g) => parseInt(g, 16)) : []);
  const a = part(left);
  const b = right === undefined ? [] : part(right);
  const groups = right === undefined ? a : [...a, ...Array<number>(Math.max(0, 8 - a.length - b.length)).fill(0), ...b];
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}
