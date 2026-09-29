using System.Net.Security;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;

namespace Tac.HeroCollector;

public sealed class TelemetrySender : IDisposable
{
    private readonly HttpClient _http;
    private readonly Uri _batchUri;
    private readonly Uri _clockUri;

    public TelemetrySender(CollectorConfig config, string configDir)
    {
        var client = X509Certificate2.CreateFromPemFile(Resolve(config.TlsCert, configDir), Resolve(config.TlsKey, configDir));
        var ca = X509CertificateLoader.LoadCertificateFromFile(Resolve(config.TlsCa, configDir));
        var handler = new HttpClientHandler();
        handler.ClientCertificates.Add(client);
        handler.ServerCertificateCustomValidationCallback = (_, certificate, _, errors) => ValidateServer(certificate, ca, errors);
        _http = new(handler) { Timeout = TimeSpan.FromSeconds(5) };
        var endpoint = config.Endpoint.TrimEnd('/') + "/";
        _batchUri = new(new Uri(endpoint), "v1/batches");
        _clockUri = new(new Uri(endpoint), "v1/clock");
    }

    public async Task SendBatchAsync(string json, CancellationToken cancellationToken)
    {
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        using var response = await _http.PostAsync(_batchUri, content, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    public async Task SendClockAsync(ClockExchange exchange, JsonSerializerOptions json, CancellationToken cancellationToken)
    {
        using var content = new StringContent(JsonSerializer.Serialize(exchange, json), Encoding.UTF8, "application/json");
        using var response = await _http.PostAsync(_clockUri, content, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    public void Dispose() => _http.Dispose();

    private static string Resolve(string path, string configDir) => Path.IsPathRooted(path) ? path : Path.Combine(configDir, path);

    private static bool ValidateServer(X509Certificate2? certificate, X509Certificate2 ca, SslPolicyErrors errors)
    {
        if (certificate is null || errors.HasFlag(SslPolicyErrors.RemoteCertificateNameMismatch)) return false;
        using var chain = new X509Chain();
        chain.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust;
        chain.ChainPolicy.CustomTrustStore.Add(ca);
        chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
        return chain.Build(certificate);
    }
}
