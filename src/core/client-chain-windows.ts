import type {
  ChainEnd,
  ChainLink,
  ChainReading,
  LinkStart
} from "./client-ancestor.js";

/**
 * Parses the Windows output: one `pid TAB ppid TAB start TAB kind` line per link, then `end TAB reason`. A malformed
 * line makes the reading unavailable with a fixed reason, and the line is never quoted.
 */
export function parseWindowsChain(output: string): ChainReading {
  const lines = output.split(/\r?\n/).filter((line) => line.trim() !== "");
  const end = lines.find((line) => line.startsWith("end\t"));
  const rows = lines.filter((line) => !line.startsWith("end\t"));
  const links = rows.map(windowsLinkOf);
  if (end === undefined || links.some((link) => link === undefined)) {
    return { status: "unavailable", reason: "invalid_output" };
  }
  return {
    status: "available",
    links: links as ChainLink[],
    end: endOfWindows(end)
  };
}

function windowsLinkOf(row: string): ChainLink | undefined {
  const parts = row.split("\t");
  if (parts.length !== 4) return undefined;
  const pid = integerOf(parts[0]);
  const ppid = integerOf(parts[1]);
  const kind = parts[3];
  if (pid === undefined || ppid === undefined) return undefined;
  if (kind !== "claude" && kind !== "other" && kind !== "unknown") {
    return undefined;
  }
  return { pid, ppid, start: epochStartOf(parts[2]), kind };
}

function epochStartOf(text: string): LinkStart | undefined {
  const ms = integerOf(text);
  if (ms === undefined) return undefined;
  return { kind: "epoch", ms };
}

function endOfWindows(line: string): ChainEnd {
  const reason = line.slice("end\t".length).trim();
  if (reason === "root" || reason === "gone" || reason === "limit") {
    return reason;
  }
  return "unreadable";
}

function integerOf(text: string): number | undefined {
  if (text.trim() === "") return undefined;
  const value = Number(text);
  if (!Number.isSafeInteger(value)) return undefined;
  return value;
}

/** The PowerShell script, encoded for `-EncodedCommand`, so no quoting reaches the command line. */
export function encodedScriptOf(pid: number, levels: number): string {
  return Buffer.from(windowsScriptOf(pid, levels), "utf16le").toString(
    "base64"
  );
}

/**
 * The walk script. The image, the executable and the script rule mirror `clientKindOf` in client-kind.ts, and the
 * argument split mirrors `splitCommandLine` in command-line.ts; a test runs this script against real processes and
 * compares it with the TypeScript classifier on the same table.
 */
export function windowsScriptOf(pid: number, levels: number): string {
  return [
    "$t = [char]9; $all = @{};",
    "Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,Name,CreationDate,ExecutablePath,CommandLine | ForEach-Object { $all[[int]$_.ProcessId] = $_ };",
    "function Get-Segments([string]$path) { return @(([string]$path).ToLower() -split '[\\\\/]+' | Where-Object { $_ -ne '' }) };",
    "function Test-Run($segs, $run) { for ($i = 0; $i -lt $segs.Count; $i++) { $ok = $true; for ($k = 0; $k -lt $run.Count; $k++) { if ($i + $k -ge $segs.Count -or $segs[$i + $k] -ne $run[$k]) { $ok = $false } }; if ($ok) { return $true } }; return $false };",
    "function Test-Versioned($segs) { for ($i = 0; $i + 2 -lt $segs.Count; $i++) { if ($segs[$i] -eq 'claude' -and $segs[$i + 1] -eq 'versions') { return $true } }; return $false };",
    "function Get-Kind($image, $exe, $cmd) { if ($image -eq 'claude') { return 'claude' }; if ($null -eq $exe -or [string]$exe -eq '') { return 'unknown' }; $segs = @(Get-Segments $exe); if ((Test-Run $segs @('@anthropic-ai','claude-code')) -or (Test-Versioned $segs)) { return 'claude' }; if (@('node','bun') -notcontains $image) { return 'other' }; if ($null -eq $cmd) { return 'unknown' }; $tokens = @([regex]::Matches([string]$cmd, '\"([^\"]*)\"|(\\S+)') | ForEach-Object { if ($_.Groups[1].Success) { $_.Groups[1].Value } else { $_.Groups[2].Value } }); $scripts = @($tokens | Select-Object -Skip 1 | Where-Object { $_.ToLower() -match '\\.[cm]?js$' }); foreach ($s in $scripts) { if (Test-Run (Get-Segments $s) @('@anthropic-ai','claude-code')) { return 'claude' } }; return 'other' };",
    `$p = ${pid}; $end = 'limit';`,
    `for ($i = 0; $i -le ${levels}; $i++) { $r = $all[$p]; if ($null -eq $r) { $end = 'gone'; break }; $image = ([string]$r.Name).Trim().ToLower() -replace '\\.exe$', ''; $start = ''; if ($r.CreationDate) { $start = ([DateTimeOffset]$r.CreationDate).ToUnixTimeMilliseconds() }; $kind = Get-Kind $image $r.ExecutablePath $r.CommandLine; [string]$r.ProcessId + $t + [string]$r.ParentProcessId + $t + [string]$start + $t + $kind; if ([int]$r.ParentProcessId -eq 0) { $end = 'root'; break }; $p = [int]$r.ParentProcessId };`,
    "[string]'end' + $t + $end"
  ].join(" ");
}
