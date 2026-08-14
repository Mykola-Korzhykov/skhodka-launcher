package ru.skhodkadaunov.auth.client;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.networking.v1.ClientLoginNetworking;
import net.fabricmc.fabric.api.networking.v1.PacketByteBufs;
import net.minecraft.network.FriendlyByteBuf;
import ru.skhodkadaunov.auth.AuthProtocol;

public final class ClientAuthAdapter implements ClientModInitializer {
    @Override
    public void onInitializeClient() {
        ClientLoginNetworking.registerGlobalReceiver(AuthProtocol.CHANNEL,
            (client, handler, query, callbacksConsumer) -> {
                String uuidValue = System.getenv("SKHODKA_ACCOUNT_UUID");
                String token = System.getenv("SKHODKA_GAME_SESSION");
                if (uuidValue == null || token == null ||
                    token.length() < 20 || token.length() > AuthProtocol.MAX_TOKEN_LENGTH) {
                    return CompletableFuture.completedFuture(null);
                }
                try {
                    UUID accountUuid = UUID.fromString(uuidValue);
                    FriendlyByteBuf response = PacketByteBufs.create();
                    response.writeUtf(accountUuid.toString(), 36);
                    response.writeUtf(token, AuthProtocol.MAX_TOKEN_LENGTH);
                    return CompletableFuture.completedFuture(response);
                } catch (IllegalArgumentException invalidHandoff) {
                    return CompletableFuture.completedFuture(null);
                }
            });
    }
}
