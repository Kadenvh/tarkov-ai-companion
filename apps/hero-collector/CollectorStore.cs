using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Tac.HeroCollector;

public sealed class CollectorStore
{
    private const long MaxSpoolBytes = 256L * 1024 * 1024;
    private readonly string _statePath;
    private readonly string _spoolDir;
    private readonly JsonSerializerOptions _json;
    private CollectorState _state;

    public CollectorStore(string dataDir, JsonSerializerOptions json)
    {
        Directory.CreateDirectory(dataDir);
        _spoolDir = Directory.CreateDirectory(Path.Combine(dataDir, "spool")).FullName;
        _statePath = Path.Combine(dataDir, "state.json");
        _json = json;
        var bootId = CurrentBootId();
        _state = LoadState() is { } saved && saved.BootId == bootId ? saved : new(bootId, 0);
        SaveState();
    }

    public Guid BootId => _state.BootId;
    public long NextSequence => _state.NextSequence;
    public int QueueDepth => Directory.EnumerateFiles(_spoolDir, "*.json").Count();

    public void Enqueue(TelemetryBatch batch)
    {
        var path = Path.Combine(_spoolDir, $"{batch.SeqStart:D20}.json");
        File.WriteAllText(path, JsonSerializer.Serialize(batch, _json), Encoding.UTF8);
        _state = _state with { NextSequence = batch.SeqEnd + 1 };
        SaveState();
        EnforceQuota();
    }

    public string? OldestBatchPath() => Directory.EnumerateFiles(_spoolDir, "*.json").Order().FirstOrDefault();
    public string ReadBatch(string path) => File.ReadAllText(path, Encoding.UTF8);
    public void Acknowledge(string path) => File.Delete(path);

    private CollectorState? LoadState() => File.Exists(_statePath) ? JsonSerializer.Deserialize<CollectorState>(File.ReadAllText(_statePath), _json) : null;
    private void SaveState() => File.WriteAllText(_statePath, JsonSerializer.Serialize(_state, _json), Encoding.UTF8);

    private void EnforceQuota()
    {
        var files = Directory.EnumerateFiles(_spoolDir, "*.json").Select(path => new FileInfo(path)).OrderBy(file => file.Name).ToList();
        var total = files.Sum(file => file.Length);
        foreach (var file in files)
        {
            if (total <= MaxSpoolBytes) break;
            total -= file.Length;
            file.Delete();
        }
    }

    private static Guid CurrentBootId()
    {
        var bootMinute = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - Environment.TickCount64) / 60000;
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes($"{Environment.MachineName}:{bootMinute}"))[..16];
        bytes[6] = (byte)((bytes[6] & 0x0f) | 0x50);
        bytes[8] = (byte)((bytes[8] & 0x3f) | 0x80);
        return new Guid(bytes);
    }
}
