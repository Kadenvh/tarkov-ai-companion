using System.Text.Json;
using Tac.HeroCollector;

var json = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower };
if (args.Contains("--self-test"))
{
    var records = new MetricsSampler().Sample(0);
    if (records.Length != 2 || records[0].Sequence != 0 || records[1].Sequence != 1) return 1;
    Console.WriteLine(JsonSerializer.Serialize(records, json));
    return 0;
}

var configPath = Path.GetFullPath(args.FirstOrDefault(arg => !arg.StartsWith("--")) ?? Path.Combine(AppContext.BaseDirectory, "collector-config.json"));
var config = JsonSerializer.Deserialize<CollectorConfig>(File.ReadAllText(configPath), json) ?? throw new InvalidOperationException("Invalid collector config.");
var configDir = Path.GetDirectoryName(configPath)!;
var dataDir = config.DataDir ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Tarkov AI Companion", "telemetry");
var store = new CollectorStore(dataDir, json);
var sampler = new MetricsSampler();
using var sender = new TelemetrySender(config, configDir);
using var cancellation = new CancellationTokenSource();
Console.CancelKeyPress += (_, eventArgs) => { eventArgs.Cancel = true; cancellation.Cancel(); };

var lastClock = DateTimeOffset.MinValue;
while (!cancellation.IsCancellationRequested)
{
    var started = DateTimeOffset.UtcNow;
    var records = sampler.Sample(store.NextSequence);
    var batch = new TelemetryBatch(1, config.HostId, store.BootId, records[0].Sequence, records[^1].Sequence, (started.ToUnixTimeMilliseconds() * 1_000_000L).ToString(), records);
    store.Enqueue(batch);
    var pending = store.OldestBatchPath();
    if (pending is not null)
    {
        try { await sender.SendBatchAsync(store.ReadBatch(pending), cancellation.Token); store.Acknowledge(pending); }
        catch (Exception error) when (error is not OperationCanceledException) { Console.Error.WriteLine($"[{DateTimeOffset.Now:O}] send deferred: {error.Message}"); }
    }
    if (started - lastClock >= TimeSpan.FromSeconds(30))
    {
        try
        {
            var t0 = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1_000_000L).ToString();
            await sender.SendClockAsync(new(1, config.HostId, store.BootId, t0), json, cancellation.Token);
            lastClock = started;
        }
        catch (Exception error) when (error is not OperationCanceledException) { Console.Error.WriteLine($"[{DateTimeOffset.Now:O}] clock deferred: {error.Message}"); }
    }
    var delay = TimeSpan.FromSeconds(1) - (DateTimeOffset.UtcNow - started);
    if (delay > TimeSpan.Zero) await Task.Delay(delay, cancellation.Token);
}

return 0;
