package ru.skhodkadaunov.auth;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

final class SessionValidator {
    private static final Gson GSON = new Gson();
    private final HttpClient client;
    private final URI endpoint;
    private final String serverSecret;

    SessionValidator(String apiUrl, String serverSecret) {
        URI base = URI.create(apiUrl);
        boolean localDevelopment = "http".equals(base.getScheme()) &&
            ("localhost".equals(base.getHost()) || "127.0.0.1".equals(base.getHost()));
        if (!"https".equals(base.getScheme()) && !localDevelopment) {
            throw new IllegalArgumentException("SKHODKA_API_URL must use HTTPS outside localhost");
        }
        if (serverSecret.length() < 32) {
            throw new IllegalArgumentException("SKHODKA_SERVER_INTEGRATION_SECRET is too short");
        }
        this.endpoint = base.resolve("/game/session/validate");
        this.serverSecret = serverSecret;
        this.client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();
    }

    CompletableFuture<ValidationResult> validate(UUID accountUuid, String oneTimeToken) {
        JsonObject body = new JsonObject();
        body.addProperty("accountUuid", accountUuid.toString());
        body.addProperty("token", oneTimeToken);
        HttpRequest request = HttpRequest.newBuilder(endpoint)
            .timeout(Duration.ofSeconds(5))
            .header("content-type", "application/json")
            .header("x-server-secret", serverSecret)
            .POST(HttpRequest.BodyPublishers.ofString(GSON.toJson(body)))
            .build();
        return client.sendAsync(request, HttpResponse.BodyHandlers.ofString())
            .thenApply(response -> {
                if (response.statusCode() != 200) return ValidationResult.invalid();
                try {
                    ValidationResponse parsed = GSON.fromJson(response.body(), ValidationResponse.class);
                    return parsed != null && parsed.valid &&
                        accountUuid.toString().equals(parsed.accountUuid)
                        ? new ValidationResult(true, parsed.nickname)
                        : ValidationResult.invalid();
                } catch (RuntimeException malformedResponse) {
                    return ValidationResult.invalid();
                }
            }).exceptionally(error -> ValidationResult.invalid());
    }

    record ValidationResult(boolean valid, String nickname) {
        static ValidationResult invalid() {
            return new ValidationResult(false, "");
        }
    }

    private static final class ValidationResponse {
        boolean valid;
        String accountUuid;
        String nickname;
    }
}
