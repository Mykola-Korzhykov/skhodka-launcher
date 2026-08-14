package ru.skhodkadaunov.auth;

import net.minecraft.resources.ResourceLocation;

public final class AuthProtocol {
    public static final ResourceLocation CHANNEL =
        ResourceLocation.fromNamespaceAndPath("skhodkadaunov", "auth");
    public static final int MAX_TOKEN_LENGTH = 2048;

    private AuthProtocol() {}
}
