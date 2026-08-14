package ru.skhodkadaunov.auth;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import net.fabricmc.api.EnvType;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.networking.v1.PacketByteBufs;
import net.fabricmc.fabric.api.networking.v1.ServerLoginConnectionEvents;
import net.fabricmc.fabric.api.networking.v1.ServerLoginNetworking;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.network.chat.Component;

public final class ServerAuthAdapter implements ModInitializer {
    private static final Component AUTH_FAILED =
        Component.literal("Сессия лаунчера недействительна или истекла. Перезапустите игру через лаунчер.");

    @Override
    public void onInitialize() {
        if (FabricLoader.getInstance().getEnvironmentType() != EnvType.SERVER) return;

        String apiUrl = requireEnvironment("SKHODKA_API_URL");
        String secret = requireEnvironment("SKHODKA_SERVER_INTEGRATION_SECRET");
        SessionValidator validator = new SessionValidator(apiUrl, secret);

        ServerLoginNetworking.registerGlobalReceiver(AuthProtocol.CHANNEL,
            (server, handler, understood, buffer, synchronizer, responseSender) -> {
                if (!understood || buffer == null) {
                    handler.disconnect(AUTH_FAILED);
                    return;
                }
                final UUID accountUuid;
                final String token;
                try {
                    accountUuid = UUID.fromString(buffer.readUtf(36));
                    token = buffer.readUtf(AuthProtocol.MAX_TOKEN_LENGTH);
                    if (token.length() < 20) throw new IllegalArgumentException("short token");
                } catch (RuntimeException malformedPayload) {
                    handler.disconnect(AUTH_FAILED);
                    return;
                }

                CompletableFuture<Void> gate = validator.validate(accountUuid, token)
                    .thenCompose(result -> {
                        CompletableFuture<Void> completedOnServer = new CompletableFuture<>();
                        server.execute(() -> {
                            if (!result.valid()) handler.disconnect(AUTH_FAILED);
                            completedOnServer.complete(null);
                        });
                        return completedOnServer;
                    });
                synchronizer.waitFor(gate);
            });

        ServerLoginConnectionEvents.QUERY_START.register((handler, server, sender, synchronizer) ->
            sender.sendPacket(AuthProtocol.CHANNEL, PacketByteBufs.empty()));
    }

    private static String requireEnvironment(String name) {
        String value = System.getenv(name);
        if (value == null || value.isBlank()) {
            throw new IllegalStateException(name + " is required on the dedicated server");
        }
        return value;
    }
}
