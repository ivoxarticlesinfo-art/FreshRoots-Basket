package com.aiya.mobile;

final class LocalLlama {
    interface TokenListener {
        void onToken(String text);
    }

    static {
        System.loadLibrary("aiya_llama");
    }

    private LocalLlama() {}

    static long loadModel(String path, int contextSize, int threads) {
        return nativeLoadModel(path, contextSize, threads);
    }

    static void unloadModel(long handle) {
        nativeUnloadModel(handle);
    }

    static void generate(
        long handle,
        String[] roles,
        String[] contents,
        int maxTokens,
        float temperature,
        TokenListener listener
    ) {
        nativeGenerate(handle, roles, contents, maxTokens, temperature, listener);
    }

    static void stop(long handle) {
        nativeStop(handle);
    }

    static void resetStop(long handle) {
        nativeResetStop(handle);
    }

    private static native long nativeLoadModel(String path, int contextSize, int threads);

    private static native void nativeUnloadModel(long handle);

    private static native void nativeGenerate(
        long handle,
        String[] roles,
        String[] contents,
        int maxTokens,
        float temperature,
        TokenListener listener
    );

    private static native void nativeStop(long handle);

    private static native void nativeResetStop(long handle);
}
