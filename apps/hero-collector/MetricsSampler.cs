using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;

namespace Tac.HeroCollector;

public sealed class MetricsSampler
{
    private CpuTimes _hostCpu = ReadCpuTimes();
    private NetworkCounters _network = ReadNetwork();
    private long _previousQpc = Stopwatch.GetTimestamp();
    private TimeSpan _gameCpu;
    private int? _gamePid;

    public TelemetryRecord[] Sample(long sequence)
    {
        var qpc = Stopwatch.GetTimestamp();
        var utcNs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1_000_000L;
        var process = FindGameProcess();
        var metric = BuildMetric(sequence, utcNs, _previousQpc, qpc, process);
        var health = BuildHealth(sequence + 1, utcNs, _previousQpc, qpc);
        _previousQpc = qpc;
        process?.Dispose();
        return [metric, health];
    }

    private TelemetryRecord BuildMetric(long sequence, long utcNs, long startQpc, long endQpc, Process? game)
    {
        var currentCpu = ReadCpuTimes();
        var totalDelta = currentCpu.Total - _hostCpu.Total;
        var idleDelta = currentCpu.Idle - _hostCpu.Idle;
        _hostCpu = currentCpu;
        var memory = ReadMemory();
        var currentNetwork = ReadNetwork();
        var elapsedSeconds = (endQpc - startQpc) / (double)Stopwatch.Frequency;
        var receivedBps = elapsedSeconds <= 0 ? 0 : Math.Max(0, currentNetwork.ReceivedBytes - _network.ReceivedBytes) / elapsedSeconds;
        var sentBps = elapsedSeconds <= 0 ? 0 : Math.Max(0, currentNetwork.SentBytes - _network.SentBytes) / elapsedSeconds;
        _network = currentNetwork;
        var gameCpu = ReadGameCpu(game, startQpc, endQpc);
        string[] missing = ["SOURCE_MISSING"];
        return NewRecord("metric_1s", sequence, utcNs, startQpc, endQpc, missing, new()
        {
            ["cpu_pct"] = totalDelta == 0 ? null : Math.Round(100d * (1d - (double)idleDelta / totalDelta), 2),
            ["process_cpu_pct"] = gameCpu,
            ["mem_used_mib"] = Math.Round((memory.Total - memory.Available) / 1048576d, 1),
            ["process_rss_mib"] = game is null ? null : Math.Round(game.WorkingSet64 / 1048576d, 1),
            ["gpu_pct"] = null,
            ["vram_used_mib"] = null,
            ["disk_read_bps"] = null,
            ["disk_write_bps"] = null,
            ["nic_rx_bps"] = Math.Round(receivedBps),
            ["nic_tx_bps"] = Math.Round(sentBps),
            ["game_pid"] = game?.Id,
        });
    }

    private static TelemetryRecord BuildHealth(long sequence, long utcNs, long startQpc, long endQpc)
    {
        using var current = Process.GetCurrentProcess();
        return NewRecord("agent_health", sequence, utcNs, startQpc, endQpc, [], new()
        {
            ["cpu_pct"] = null,
            ["ram_mib"] = Math.Round(current.WorkingSet64 / 1048576d, 1),
            ["disk_write_bps"] = null,
            ["network_bps"] = null,
            ["queue_depth"] = 0,
            ["dropped_records"] = 0,
            ["ingest_delay_ms"] = 0,
        });
    }

    private double? ReadGameCpu(Process? game, long startQpc, long endQpc)
    {
        if (game is null) { _gamePid = null; _gameCpu = default; return null; }
        var current = game.TotalProcessorTime;
        if (_gamePid != game.Id) { _gamePid = game.Id; _gameCpu = current; return null; }
        var elapsed = (endQpc - startQpc) / (double)Stopwatch.Frequency;
        var percent = elapsed <= 0 ? 0 : (current - _gameCpu).TotalSeconds / elapsed * 100d / Environment.ProcessorCount;
        _gameCpu = current;
        return Math.Round(percent, 3);
    }

    private static Process? FindGameProcess() => Process.GetProcessesByName("EscapeFromTarkov").FirstOrDefault();

    private static TelemetryRecord NewRecord(string kind, long sequence, long utcNs, long startQpc, long endQpc, string[] flags, Dictionary<string, object?> data) =>
        new(kind, utcNs.ToString(), endQpc.ToString(), Stopwatch.Frequency, sequence, startQpc.ToString(), endQpc.ToString(), 0, flags, data);

    private static NetworkCounters ReadNetwork()
    {
        long received = 0, sent = 0;
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces().Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback))
        {
            var stats = nic.GetIPv4Statistics();
            received += stats.BytesReceived;
            sent += stats.BytesSent;
        }
        return new(received, sent);
    }

    private static CpuTimes ReadCpuTimes()
    {
        if (!GetSystemTimes(out var idle, out var kernel, out var user)) throw new InvalidOperationException("GetSystemTimes failed.");
        var idleValue = idle.ToUInt64();
        return new(idleValue, kernel.ToUInt64() + user.ToUInt64());
    }

    private static MemoryCounters ReadMemory()
    {
        var status = new MemoryStatus { Length = (uint)Marshal.SizeOf<MemoryStatus>() };
        if (!GlobalMemoryStatusEx(ref status)) throw new InvalidOperationException("GlobalMemoryStatusEx failed.");
        return new(status.TotalPhysical, status.AvailablePhysical);
    }

    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetSystemTimes(out FileTime idle, out FileTime kernel, out FileTime user);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);

    [StructLayout(LayoutKind.Sequential)] private struct FileTime { public uint Low; public uint High; public readonly ulong ToUInt64() => ((ulong)High << 32) | Low; }
    [StructLayout(LayoutKind.Sequential)] private struct MemoryStatus { public uint Length; public uint Load; public ulong TotalPhysical; public ulong AvailablePhysical; public ulong TotalPageFile; public ulong AvailablePageFile; public ulong TotalVirtual; public ulong AvailableVirtual; public ulong AvailableExtendedVirtual; }
    private readonly record struct CpuTimes(ulong Idle, ulong Total);
    private readonly record struct MemoryCounters(ulong Total, ulong Available);
    private readonly record struct NetworkCounters(long ReceivedBytes, long SentBytes);
}
