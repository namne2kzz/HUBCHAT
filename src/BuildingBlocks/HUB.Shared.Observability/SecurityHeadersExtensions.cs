using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace HUB.Shared.Observability;

/// <summary>
/// Adds HTTP security response headers (CSP, X-Frame-Options, X-Content-Type-Options,
/// Referrer-Policy, Permissions-Policy) to every response.
/// </summary>
/// <remarks>
/// Applied once at the YARP gateway (the single ingress) so every proxied service response carries
/// the headers without each service repeating the configuration. These are defence-in-depth headers:
/// the Content-Security-Policy limits what the browser will execute or load even if an XSS payload
/// reaches the page — the main mitigation while HUB still stores its token in localStorage —
/// and frame-ancestors / X-Frame-Options block clickjacking. Headers are written via
/// <see cref="HttpResponse.OnStarting(Func{Task})"/> because they cannot be set once the response has begun.
/// </remarks>
public static class SecurityHeadersExtensions
{
    /// <summary>
    /// Content-Security-Policy for the HUB SPA served through the gateway. script-src is kept strict
    /// ('self'); style-src allows 'unsafe-inline' because Angular injects inline component styles.
    /// connect-src allows https/wss so the SPA can reach the API and SignalR hubs through the gateway.
    /// </summary>
    private const string ContentSecurityPolicy =
        "default-src 'self'; " +
        "script-src 'self'; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
        "font-src 'self' https://fonts.gstatic.com; " +
        "img-src 'self' data: blob:; " +
        "connect-src 'self' https: wss:; " +
        "frame-ancestors 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'";

    /// <summary>Adds the security-header middleware. Call early so the headers cover error responses too.</summary>
    /// <param name="app">The application builder.</param>
    /// <returns>The same application builder for chaining.</returns>
    public static IApplicationBuilder UseHubSecurityHeaders(this IApplicationBuilder app)
    {
        return app.Use(async (context, next) =>
        {
            context.Response.OnStarting(() =>
            {
                var headers = context.Response.Headers;

                // TryAdd: never clobber a header a downstream service set deliberately.
                headers.TryAdd("Content-Security-Policy", ContentSecurityPolicy);
                headers.TryAdd("X-Frame-Options", "DENY");
                headers.TryAdd("X-Content-Type-Options", "nosniff");
                headers.TryAdd("Referrer-Policy", "strict-origin-when-cross-origin");
                headers.TryAdd("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

                return Task.CompletedTask;
            });

            await next();
        });
    }
}
