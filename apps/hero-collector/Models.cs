using System.Text.Json.Serialization;

namespace Tac.HeroCollector;

public sealed record CollectorConfig(
    string Endpoint,
    string HostId,
    string TlsCert,
    string TlsKey,
    string TlsCa,
    string? DataDir = null);

public sealed record TelemetryRecord(
    string Kind,
    string UtcNs,
    string QpcTicks,
    long QpcFrequency,
    long Sequence,
    string WindowStartQpc,
    string WindowEndQpc,
    int TimeEpoch,
    string[] QualityFlags,
    Dictionary<string, object?> Data,
    string? RaidId = null,
    string? Phase = null);

public sealed record TelemetryBatch(
    int SchemaVersion,
    string HostId,
    Guid BootId,
    long SeqStart,
    long SeqEnd,
    string SentUtcNs,
    TelemetryRecord[] Records);

public sealed record ClockExchange(int SchemaVersion, string HostId, Guid BootId, string T0UtcNs);
public sealed record CollectorState(Guid BootId, long NextSequence);
