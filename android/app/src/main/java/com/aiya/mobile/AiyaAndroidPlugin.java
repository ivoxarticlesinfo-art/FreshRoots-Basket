package com.aiya.mobile;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.annotation.Nullable;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.NetworkInterface;
import java.net.URL;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

@CapacitorPlugin(name = "AiyaAndroid")
public class AiyaAndroidPlugin extends Plugin {
    private static final String folderPreferences = "aiya.android.model-folders";
    private static final String chatPreferences = "aiya.android.chat-history";
    private static final int defaultContextSize = 2048;
    private final ExecutorService background = Executors.newCachedThreadPool();
    private final ExecutorService modelOperations = Executors.newSingleThreadExecutor();
    private final ExecutorService generationExecutor = Executors.newSingleThreadExecutor();
    private final AtomicReference<Generation> activeGeneration = new AtomicReference<>();
    private volatile ActiveModel activeModel;

    @PluginMethod
    public void getModelFolders(PluginCall call) {
        try {
            call.resolve(new JSObject().put("directories", readFolders()));
        } catch (JSONException error) {
            call.reject("Saved model folders could not be loaded.", error);
        }
    }

    @PluginMethod
    public void chooseModelFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handleModelFolderResult");
    }

    @PluginMethod
    public void saveExport(PluginCall call) {
        String fileName = call.getString("fileName");
        String mimeType = call.getString("mimeType");
        String contentBase64 = call.getString("contentBase64");
        if (fileName == null || fileName.trim().isEmpty() || mimeType == null || contentBase64 == null
            || contentBase64.length() > 28_000_000) {
            call.reject("The export file is invalid or too large to save.");
            return;
        }
        String extension = fileName.substring(fileName.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT);
        boolean supported = ("txt".equals(extension) && "text/plain".equals(mimeType))
            || ("docx".equals(extension) && "application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(mimeType))
            || ("pdf".equals(extension) && "application/pdf".equals(mimeType))
            || ("png".equals(extension) && "image/png".equals(mimeType));
        if (!supported) {
            call.reject("Choose a supported export format.");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, fileName.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_"));
        startActivityForResult(call, intent, "handleSaveExportResult");
    }

    @ActivityCallback
    private void handleSaveExportResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null
            || result.getData().getData() == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        String contentBase64 = call.getString("contentBase64");
        if (contentBase64 == null) {
            call.reject("The export data is missing.");
            return;
        }
        Uri uri = result.getData().getData();
        try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IOException("The selected location could not be opened.");
            output.write(Base64.decode(contentBase64, Base64.DEFAULT));
            output.flush();
            call.resolve(new JSObject().put("saved", true));
        } catch (IOException | IllegalArgumentException | SecurityException error) {
            call.reject("AIYA could not save the export file.", error);
        }
    }

    @ActivityCallback
    private void handleModelFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve(new JSObject().put("directory", JSONObject.NULL));
            return;
        }

        Uri uri = result.getData().getData();
        if (uri == null) {
            call.reject("The selected folder did not provide a readable location.");
            return;
        }

        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            DocumentFile document = DocumentFile.fromTreeUri(getContext(), uri);
            if (document == null || !document.isDirectory()) {
                call.reject("The selected location is not a readable folder.");
                return;
            }

            JSONObject folder = new JSONObject()
                .put("id", UUID.randomUUID().toString())
                .put("name", document.getName() == null ? "Model folder" : document.getName())
                .put("uri", uri.toString())
                .put("addedAt", System.currentTimeMillis());
            JSONArray folders = readFolderRecords();
            JSONObject existing = null;
            for (int index = 0; index < folders.length(); index++) {
                JSONObject saved = folders.getJSONObject(index);
                if (uri.toString().equals(saved.optString("uri"))) {
                    existing = saved;
                    break;
                }
            }
            if (existing == null) {
                folders.put(folder);
                saveFolderRecords(folders);
            } else {
                folder = existing;
            }
            call.resolve(new JSObject().put("directory", toPublicFolder(folder)));
        } catch (SecurityException | JSONException error) {
            call.reject("AIYA could not keep access to the selected folder.", error);
        }
    }

    @PluginMethod
    public void removeModelFolder(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.isEmpty()) {
            call.reject("A saved folder ID is required.");
            return;
        }

        try {
            JSONArray current = readFolderRecords();
            JSONArray next = new JSONArray();
            String removedUri = null;
            for (int index = 0; index < current.length(); index++) {
                JSONObject folder = current.getJSONObject(index);
                if (id.equals(folder.optString("id"))) removedUri = folder.optString("uri");
                else next.put(folder);
            }
            if (removedUri != null) {
                getContext().getContentResolver().releasePersistableUriPermission(
                    Uri.parse(removedUri),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            }
            saveFolderRecords(next);
            call.resolve();
        } catch (JSONException | RuntimeException error) {
            call.reject("The saved folder could not be removed.", error);
        }
    }

    @PluginMethod
    public void scanModelFolder(PluginCall call) {
        String id = call.getString("id");
        Integer requestedDepth = call.getInt("maxDepth");
        if (id == null || id.isEmpty() || requestedDepth == null || requestedDepth < 0 || requestedDepth > 8) {
            call.reject("A valid folder ID and scan depth are required.");
            return;
        }

        background.execute(() -> {
            try {
                JSONObject record = findFolderRecord(id);
                if (record == null) throw new IOException("The model folder is no longer registered.");
                DocumentFile folder = resolveFolderDocument(record);

                JSONArray models = new JSONArray();
                scanDocuments(folder, record.getString("id"), record.getString("name"), "", 0, requestedDepth, models);
                call.resolve(new JSObject().put("models", models));
            } catch (IOException | JSONException | RuntimeException error) {
                call.reject(error.getMessage() == null ? "The model folder could not be scanned." : error.getMessage(), error);
            }
        });
    }

    @PluginMethod
    public void fetchCatalog(PluginCall call) {
        String address = call.getString("url");
        background.execute(() -> {
            HttpURLConnection connection = null;
            try {
                if (address == null || address.length() > 4096) {
                    throw new IOException("A valid public model catalog URL is required.");
                }
                URI uri = URI.create(address);
                if (
                    !"https".equalsIgnoreCase(uri.getScheme())
                        || !"huggingface.co".equalsIgnoreCase(uri.getHost())
                        || uri.getUserInfo() != null
                        || uri.getPath() == null
                        || !uri.getPath().startsWith("/api/models")
                ) {
                    throw new IOException("AIYA only fetches public model catalog data from Hugging Face.");
                }
                connection = (HttpURLConnection) new URL(uri.toString()).openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(20000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Accept", "application/json");
                int status = connection.getResponseCode();
                InputStream input = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
                String text = readAll(input);
                if (status < 200 || status >= 300) {
                    throw new IOException("The public model catalog request failed (HTTP " + status + ").");
                }
                Object data = new JSONTokener(text).nextValue();
                call.resolve(new JSObject().put("data", data));
            } catch (IllegalArgumentException | IOException | JSONException error) {
                call.reject(error.getMessage() == null ? "The public model catalog request failed." : error.getMessage(), error);
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    @PluginMethod
    public void listOllamaModels(PluginCall call) {
        String baseUrl = call.getString("url");
        background.execute(() -> {
            try {
                JSONObject response = requestJson(baseUrl, "/api/tags", null, 10000);
                JSONArray sourceModels = response.optJSONArray("models");
                if (sourceModels == null) throw new IOException("Ollama returned an invalid model list.");
                JSONArray models = new JSONArray();
                for (int index = 0; index < sourceModels.length(); index++) {
                    JSONObject model = sourceModels.optJSONObject(index);
                    if (model == null) continue;
                    String name = model.optString("name", model.optString("model", ""));
                    if (name.trim().isEmpty()) continue;
                    JSONObject details = model.optJSONObject("details");
                    if (details == null) details = new JSONObject();
                    models.put(new JSObject()
                        .put("name", name)
                        .put("size", Math.max(0, model.optLong("size", 0)))
                        .put("format", details.optString("format", ""))
                        .put("family", details.optString("family", ""))
                        .put("parameterSize", details.optString("parameter_size", ""))
                        .put("quantizationLevel", details.optString("quantization_level", "")));
                }
                call.resolve(new JSObject().put("models", models));
            } catch (IOException | JSONException | RuntimeException error) {
                call.reject(error.getMessage() == null ? "Could not read the Ollama model list." : error.getMessage(), error);
            }
        });
    }

    @PluginMethod
    public void getNetworkAddresses(PluginCall call) {
        try {
            JSONArray addresses = new JSONArray();
            List<NetworkAddress> available = new ArrayList<>();
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
                NetworkInterface network = interfaces.nextElement();
                if (!network.isUp() || network.isLoopback()) continue;
                Enumeration<java.net.InetAddress> addressesOnInterface = network.getInetAddresses();
                while (addressesOnInterface.hasMoreElements()) {
                    java.net.InetAddress address = addressesOnInterface.nextElement();
                    if (
                        address instanceof Inet4Address
                            && address.isSiteLocalAddress()
                            && !address.isLoopbackAddress()
                            && !address.isLinkLocalAddress()
                    ) {
                        available.add(new NetworkAddress(network.getDisplayName(), address.getHostAddress()));
                    }
                }
            }
            Collections.sort(available, (left, right) -> left.address.compareTo(right.address));
            for (NetworkAddress address : available) {
                addresses.put(new JSObject()
                    .put("interfaceName", address.interfaceName)
                    .put("address", address.address));
            }
            call.resolve(new JSObject().put("addresses", addresses));
        } catch (java.net.SocketException | SecurityException error) {
            call.reject("Could not read this device's network addresses.", error);
        }
    }

    @PluginMethod
    public void loadModel(PluginCall call) {
        JSObject selection = call.getObject("selection");
        String chatId = call.getString("chatId");
        if (selection == null) {
            call.reject("A model selection is required.");
            return;
        }
        if (chatId == null || !isValidChatId(chatId)) {
            call.reject("Select a valid chat before loading a model.");
            return;
        }
        if (activeGeneration.get() != null) {
            call.reject("Stop the current response before loading or switching chats.");
            return;
        }

        modelOperations.execute(() -> {
            try {
                ActiveModel loaded = "ollama".equals(selection.getString("source"))
                    ? loadOllamaModel(selection, chatId)
                    : loadGgufModel(selection, chatId);
                call.resolve(toLoadedModelState(loaded));
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                call.reject("Model loading was interrupted.", error);
            } catch (IOException | JSONException | RuntimeException error) {
                call.reject(error.getMessage() == null ? "The selected model could not be loaded." : error.getMessage(), error);
            } catch (LinkageError error) {
                call.reject("The on-device GGUF runtime is unavailable in this build: " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void unloadModel(PluginCall call) {
        modelOperations.execute(() -> {
            try {
                stopAndWaitForGeneration();
                unloadActiveModel();
                call.resolve();
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                call.reject("The active model could not be unloaded.", error);
            } catch (IOException | JSONException error) {
                call.reject("The active model could not be unloaded.", error);
            }
        });
    }

    @PluginMethod
    public void getChatMessages(PluginCall call) {
        String chatId = call.getString("chatId");
        if (!isValidChatId(chatId)) {
            call.reject("Select a valid chat.");
            return;
        }
        try {
            call.resolve(new JSObject().put("messages", new JSONArray(readMessages(androidChatKey(chatId)))));
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
        }
    }

    @PluginMethod
    public void deleteChatMessages(PluginCall call) {
        String chatId = call.getString("chatId");
        if (!isValidChatId(chatId)) {
            call.reject("Select a valid chat.");
            return;
        }
        ActiveModel model = activeModel;
        if (model != null && chatId.equals(model.chatId) && activeGeneration.get() != null) {
            call.reject("Stop the current response before deleting this chat.");
            return;
        }
        boolean removed = getContext().getSharedPreferences(chatPreferences, Activity.MODE_PRIVATE)
            .edit()
            .remove(sha256(androidChatKey(chatId)))
            .commit();
        if (!removed) {
            call.reject("The chat could not be removed from local storage.");
            return;
        }
        if (model != null && chatId.equals(model.chatId)) {
            model.messages.clear();
            model.chatId = null;
        }
        call.resolve();
    }

    @PluginMethod
    public void truncateChat(PluginCall call) {
        String chatId = call.getString("chatId");
        String messageId = call.getString("messageId");
        if (!isValidChatId(chatId) || messageId == null || messageId.isEmpty()) {
            call.reject("Select a valid user message.");
            return;
        }
        ActiveModel model = activeModel;
        if (model != null && chatId.equals(model.chatId) && activeGeneration.get() != null) {
            call.reject("Stop the current response before editing or deleting a message.");
            return;
        }
        try {
            ArrayList<JSONObject> messages = readMessages(androidChatKey(chatId));
            int messageIndex = -1;
            for (int index = 0; index < messages.size(); index++) {
                if (messageId.equals(messages.get(index).optString("id"))) {
                    messageIndex = index;
                    break;
                }
            }
            if (messageIndex < 0 || !"user".equals(messages.get(messageIndex).optString("role"))) {
                call.reject("Select a user message to edit or delete.");
                return;
            }
            ArrayList<JSONObject> kept = new ArrayList<>(messages.subList(0, messageIndex));
            saveMessages(androidChatKey(chatId), kept);
            if (model != null && chatId.equals(model.chatId)) {
                model.messages.clear();
                model.messages.addAll(kept);
            }
            call.resolve(new JSObject().put("messages", new JSONArray(kept)));
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
        }
    }

    @PluginMethod
    public void updateChatMessage(PluginCall call) {
        String chatId = call.getString("chatId");
        String messageId = call.getString("messageId");
        String content = call.getString("content");
        if (!isValidChatId(chatId) || messageId == null || messageId.isEmpty()
            || content == null || content.isEmpty() || content.length() > 1_000_000) {
            call.reject("Select an assistant response and enter between 1 and 1,000,000 characters.");
            return;
        }
        ActiveModel model = activeModel;
        if (model != null && chatId.equals(model.chatId) && activeGeneration.get() != null) {
            call.reject("Stop the current response before editing a message.");
            return;
        }
        try {
            ArrayList<JSONObject> messages = readMessages(androidChatKey(chatId));
            int messageIndex = -1;
            for (int index = 0; index < messages.size(); index++) {
                if (messageId.equals(messages.get(index).optString("id"))) {
                    messageIndex = index;
                    break;
                }
            }
            if (messageIndex < 0 || !"assistant".equals(messages.get(messageIndex).optString("role"))) {
                call.reject("Select an assistant response to edit.");
                return;
            }
            messages.get(messageIndex).put("content", content);
            saveMessages(androidChatKey(chatId), messages);
            if (model != null && chatId.equals(model.chatId)) {
                model.messages.clear();
                model.messages.addAll(messages);
            }
            call.resolve(new JSObject().put("messages", new JSONArray(messages)));
        } catch (IOException | JSONException error) {
            call.reject("The assistant response could not be saved.", error);
        }
    }

    @PluginMethod
    public void sendChatMessage(PluginCall call) {
        JSObject request = call.getObject("request");
        if (request == null) {
            call.reject("A chat request is required.");
            return;
        }

        String requestId = request.getString("requestId");
        String modelId = request.getString("modelId");
        String prompt = request.getString("prompt");
        Object rawContext = request.opt("context");
        Object rawImages = request.opt("images");
        Object rawAttachments = request.opt("attachments");
        if (
            (rawContext != null && !(rawContext instanceof String))
                || (rawImages != null && !(rawImages instanceof JSONArray))
                || (rawAttachments != null && !(rawAttachments instanceof JSONArray))
        ) {
            call.reject("The message attachments are invalid.");
            return;
        }
        String context = rawContext == null ? "" : (String) rawContext;
        JSONArray images = rawImages == null ? new JSONArray() : (JSONArray) rawImages;
        JSONArray attachments = rawAttachments == null ? new JSONArray() : (JSONArray) rawAttachments;
        int maxTokens = request.optInt("maxTokens", 0);
        double temperature = request.optDouble("temperature", -1);
        ActiveModel model = activeModel;
        if (requestId == null || requestId.isEmpty() || requestId.length() > 100 || modelId == null) {
            call.reject("The chat request is invalid.");
            return;
        }
        if (prompt == null || prompt.trim().isEmpty() || prompt.length() > 16000) {
            call.reject("Messages must contain between 1 and 16,000 characters.");
            return;
        }
        if (maxTokens < 128 || maxTokens > 2048 || !Double.isFinite(temperature) || temperature < 0 || temperature > 2) {
            call.reject("Chat settings are out of range. Choose 128-2,048 response tokens and a temperature from 0 to 2.");
            return;
        }
        String chatId = request.getString("chatId");
        if (model == null || !model.modelId.equals(modelId) || chatId == null || !chatId.equals(model.chatId)) {
            call.reject("Load the selected model before sending a message.");
            return;
        }

        ArrayList<String> imageData;
        try {
            imageData = validateChatImages(images);
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
            return;
        }
        if (context.length() > 24000 || attachments.length() > 4 || attachments.toString().length() > 52000) {
            call.reject("The message or its attachments exceed AIYA's supported limits.");
            return;
        }
        try {
            validateChatAttachments(attachments);
        } catch (IOException error) {
            call.reject(error.getMessage(), error);
            return;
        }
        if (model.source.equals("gguf") && !imageData.isEmpty()) {
            call.reject("This local GGUF chat does not support image input. Switch to an Ollama vision model to analyze images.");
            return;
        }

        Generation generation = new Generation(requestId, model, imageData);
        if (!activeGeneration.compareAndSet(null, generation)) {
            call.reject("Wait for the current response to finish or stop it first.");
            return;
        }
        if (model.source.equals("gguf")) {
            try {
                LocalLlama.resetStop(model.nativeHandle);
            } catch (LinkageError | RuntimeException error) {
                activeGeneration.compareAndSet(generation, null);
                call.reject("The on-device GGUF runtime is unavailable in this build.");
                return;
            }
        }
        call.resolve();
        generationExecutor.execute(() -> generateReply(
            generation,
            prompt.trim(),
            context,
            attachments,
            maxTokens,
            (float) temperature
        ));
    }

    @PluginMethod
    public void stopChat(PluginCall call) {
        String requestId = call.getString("requestId");
        Generation generation = activeGeneration.get();
        if (requestId != null && generation != null && generation.requestId.equals(requestId)) {
            generation.cancelled.set(true);
            HttpURLConnection connection = generation.connection;
            if (connection != null) connection.disconnect();
            if (generation.model.source.equals("gguf")) LocalLlama.stop(generation.model.nativeHandle);
        }
        call.resolve();
    }

    private ActiveModel loadOllamaModel(JSONObject selection, String chatId) throws IOException, JSONException, InterruptedException {
        validateOllamaSelection(selection);
        String modelId = selection.getString("id");
        String modelName = selection.getString("modelName");
        String name = selection.getString("name");
        String serverUrl = normalizeBaseUrl(selection.getString("serverUrl"));
        ActiveModel current = activeModel;
        String legacyConversationKey = "ollama:" + serverUrl + ":" + modelName;
        if (current != null && current.modelId.equals(modelId)) {
            activateChat(current, chatId, legacyConversationKey);
            return current;
        }

        stopAndWaitForGeneration();
        unloadActiveModel();
        JSONObject preload = new JSONObject()
            .put("model", modelName)
            .put("stream", false)
            .put("keep_alive", "5m");
        JSONObject response = requestJson(serverUrl, "/api/chat", preload, 300000);
        if (response.has("error")) throw new IOException(response.optString("error"));

        String conversationKey = androidChatKey(chatId);
        ActiveModel loaded = new ActiveModel("ollama", modelId, name, modelName, serverUrl, conversationKey, 0);
        loaded.chatId = chatId;
        loaded.messages.addAll(readChatMessagesWithMigration(conversationKey, legacyConversationKey));
        activeModel = loaded;
        return loaded;
    }

    private ActiveModel loadGgufModel(JSONObject selection, String chatId) throws IOException, JSONException, InterruptedException {
        DocumentFile file = resolveModelDocument(selection);
        long fileSize = file.length();
        if (fileSize <= 0) throw new IOException("The selected GGUF file is empty or unavailable.");

        String modelId = selection.getString("id");
        String name = selection.getString("name");
        String legacyConversationKey = "gguf:" + selection.getString("directoryId") + ":" + selection.getString("relativePath") + "/" + name;
        String conversationKey = androidChatKey(chatId);
        ArrayList<JSONObject> savedMessages = readChatMessagesWithMigration(conversationKey, legacyConversationKey);
        ActiveModel current = activeModel;
        if (current != null && current.modelId.equals(modelId)) {
            current.conversationKey = conversationKey;
            current.chatId = chatId;
            current.messages.clear();
            current.messages.addAll(savedMessages);
            return current;
        }

        stopAndWaitForGeneration();
        unloadActiveModel();

        String nativePath;
        File cachedModel = null;
        try (ParcelFileDescriptor descriptor = getContext().getContentResolver().openFileDescriptor(file.getUri(), "r")) {
            if (descriptor == null) throw new IOException("Android could not open the selected model file.");
            long descriptorSize = descriptor.getStatSize();
            if (descriptorSize < 0) {
                cachedModel = copyToCache(file, modelId, fileSize);
                nativePath = cachedModel.getAbsolutePath();
            } else {
                nativePath = "/proc/self/fd/" + descriptor.getFd();
                long nativeHandle = LocalLlama.loadModel(nativePath, defaultContextSize, Math.max(2, Runtime.getRuntime().availableProcessors() / 2));
                if (nativeHandle == 0) throw new IOException("The GGUF model could not be loaded. Check its format and available memory.");
                ActiveModel loaded = new ActiveModel(
                    "gguf", modelId, name, null, null, conversationKey, nativeHandle
                );
                loaded.chatId = chatId;
                loaded.messages.addAll(savedMessages);
                activeModel = loaded;
                return loaded;
            }
        } catch (LinkageError error) {
            if (cachedModel != null) cachedModel.delete();
            throw error;
        }

        long nativeHandle;
        try {
            nativeHandle = LocalLlama.loadModel(nativePath, defaultContextSize, Math.max(2, Runtime.getRuntime().availableProcessors() / 2));
        } catch (RuntimeException | LinkageError error) {
            if (cachedModel != null) cachedModel.delete();
            throw error;
        }
        if (nativeHandle == 0) {
            if (cachedModel != null) cachedModel.delete();
            throw new IOException("The GGUF model could not be loaded. Check its format and available memory.");
        }
        ActiveModel loaded = new ActiveModel("gguf", modelId, name, null, null, conversationKey, nativeHandle);
        loaded.chatId = chatId;
        loaded.cachedModel = cachedModel;
        loaded.messages.addAll(savedMessages);
        activeModel = loaded;
        return loaded;
    }

    private void generateReply(
        Generation generation,
        String prompt,
        String context,
        JSONArray attachments,
        int maxTokens,
        float temperature
    ) {
        ActiveModel model = generation.model;
        long createdAt = System.currentTimeMillis();
        JSONObject userMessage = message(generation.requestId + ":user", "user", prompt, createdAt);
        try {
            if (!context.isEmpty()) userMessage.put("context", context);
            if (attachments.length() > 0) userMessage.put("attachments", attachments);
        } catch (JSONException error) {
            publishChatEvent(new JSObject()
                .put("type", "error")
                .put("requestId", generation.requestId)
                .put("message", "The attachments could not be saved to this conversation."));
            generation.finished.countDown();
            activeGeneration.compareAndSet(generation, null);
            return;
        }
        model.messages.add(userMessage);
        StringBuilder response = new StringBuilder();
        try {
            if (model.source.equals("ollama")) {
                streamOllamaReply(generation, maxTokens, temperature, response);
            } else {
                String[] roles = new String[model.messages.size() + 1];
                String[] contents = new String[model.messages.size() + 1];
                roles[0] = "system";
                contents[0] = "You are a helpful assistant.";
                for (int index = 0; index < model.messages.size(); index++) {
                    JSONObject message = model.messages.get(index);
                    roles[index + 1] = message.getString("role");
                    contents[index + 1] = messageContentWithContext(message);
                }
                LocalLlama.generate(
                    model.nativeHandle,
                    roles,
                    contents,
                    maxTokens,
                    temperature,
                    text -> {
                        if (!generation.cancelled.get()) {
                            response.append(text);
                            publishChatEvent(new JSObject()
                                .put("type", "token")
                                .put("requestId", generation.requestId)
                                .put("text", text));
                        }
                    }
                );
            }

            if (response.length() > 0) {
                model.messages.add(message(generation.requestId, "assistant", response.toString(), System.currentTimeMillis()));
            }
            saveMessages(model.conversationKey, model.messages);
            publishChatEvent(new JSObject()
                .put("type", generation.cancelled.get() ? "stopped" : "done")
                .put("requestId", generation.requestId));
        } catch (IOException | JSONException | RuntimeException error) {
            if (generation.cancelled.get()) {
                if (response.length() > 0) {
                    model.messages.add(message(generation.requestId, "assistant", response.toString(), System.currentTimeMillis()));
                }
                saveMessages(model.conversationKey, model.messages);
                publishChatEvent(new JSObject()
                    .put("type", "stopped")
                    .put("requestId", generation.requestId));
            } else {
                publishChatEvent(new JSObject()
                    .put("type", "error")
                    .put("requestId", generation.requestId)
                    .put("message", error.getMessage() == null ? "The chat response failed." : error.getMessage()));
            }
        } catch (LinkageError error) {
            publishChatEvent(new JSObject()
                .put("type", "error")
                .put("requestId", generation.requestId)
                .put("message", "The on-device GGUF runtime is unavailable in this build."));
        } finally {
            generation.finished.countDown();
            activeGeneration.compareAndSet(generation, null);
        }
    }

    private void streamOllamaReply(Generation generation, int maxTokens, float temperature, StringBuilder response)
        throws IOException, JSONException {
        URL url = new URL(generation.model.serverUrl + "/api/chat");
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        generation.connection = connection;
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(120000);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");

        JSONArray messages = new JSONArray();
        for (JSONObject message : generation.model.messages) {
            JSONObject item = new JSONObject()
                .put("role", message.getString("role"))
                .put("content", messageContentWithContext(message));
            if (
                message.optString("id").equals(generation.requestId + ":user")
                    && !generation.images.isEmpty()
            ) {
                item.put("images", new JSONArray(generation.images));
            }
            messages.put(item);
        }
        JSONObject payload = new JSONObject()
            .put("model", generation.model.modelName)
            .put("messages", messages)
            .put("stream", true)
            .put("keep_alive", "5m")
            .put("options", new JSONObject().put("temperature", temperature).put("num_predict", maxTokens));
        try (OutputStream output = connection.getOutputStream()) {
            output.write(payload.toString().getBytes(StandardCharsets.UTF_8));
        }

        int status = connection.getResponseCode();
        InputStream input = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
        if (status < 200 || status >= 300) {
            String detail = readAll(input);
            throw new IOException("Ollama at " + generation.model.serverUrl + " returned HTTP " + status + errorDetail(detail));
        }

        try (BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (generation.cancelled.get()) break;
                if (line.trim().isEmpty()) continue;
                JSONObject event;
                try {
                    event = new JSONObject(line);
                } catch (JSONException error) {
                    throw new IOException("Ollama returned an invalid chat response.", error);
                }
                if (event.has("error")) throw new IOException(event.optString("error"));
                JSONObject message = event.optJSONObject("message");
                String token = message == null ? "" : message.optString("content", "");
                if (!token.isEmpty()) {
                    response.append(token);
                    publishChatEvent(new JSObject()
                        .put("type", "token")
                        .put("requestId", generation.requestId)
                        .put("text", token));
                }
            }
        } finally {
            connection.disconnect();
        }
    }

    private void stopAndWaitForGeneration() throws InterruptedException {
        Generation generation = activeGeneration.get();
        if (generation == null) return;
        generation.cancelled.set(true);
        if (generation.connection != null) generation.connection.disconnect();
        if (generation.model.source.equals("gguf")) LocalLlama.stop(generation.model.nativeHandle);
        if (!generation.finished.await(30, TimeUnit.SECONDS)) {
            throw new InterruptedException("The active chat did not stop in time.");
        }
    }

    private void unloadActiveModel() throws IOException, JSONException {
        ActiveModel model = activeModel;
        if (model == null) return;
        if (model.source.equals("ollama")) {
            JSONObject payload = new JSONObject()
                .put("model", model.modelName)
                .put("stream", false)
                .put("keep_alive", 0);
            JSONObject response = requestJson(model.serverUrl, "/api/generate", payload, 30000);
            if (response.has("error")) throw new IOException(response.optString("error"));
        } else {
            LocalLlama.unloadModel(model.nativeHandle);
            activeModel = null;
            if (model.cachedModel != null && model.cachedModel.exists() && !model.cachedModel.delete()) {
                throw new IOException("The temporary model cache could not be removed.");
            }
        }
        activeModel = null;
    }

    private JSObject toLoadedModelState(ActiveModel model) throws JSONException {
        return new JSObject()
            .put("source", model.source)
            .put("modelId", model.modelId)
            .put("chatId", model.chatId)
            .put("name", model.name)
            .put("contextSize", model.contextSize)
            .put("messages", new JSONArray(model.messages));
    }

    private void publishChatEvent(JSObject event) {
        if (getActivity() == null) return;
        getActivity().runOnUiThread(() -> notifyListeners("chatEvent", event, true));
    }

    private JSONArray readFolders() throws JSONException {
        JSONArray records = readFolderRecords();
        JSONArray folders = new JSONArray();
        for (int index = 0; index < records.length(); index++) {
            folders.put(toPublicFolder(records.getJSONObject(index)));
        }
        return folders;
    }

    private JSONArray readFolderRecords() throws JSONException {
        String value = getContext().getSharedPreferences(folderPreferences, Activity.MODE_PRIVATE)
            .getString("folders", "[]");
        return new JSONArray(value);
    }

    private void saveFolderRecords(JSONArray folders) {
        getContext().getSharedPreferences(folderPreferences, Activity.MODE_PRIVATE)
            .edit()
            .putString("folders", folders.toString())
            .apply();
    }

    private JSObject toPublicFolder(JSONObject folder) {
        return new JSObject()
            .put("id", folder.optString("id"))
            .put("name", folder.optString("name"))
            .put("addedAt", folder.optLong("addedAt"));
    }

    @Nullable
    private JSONObject findFolderRecord(String id) throws JSONException {
        JSONArray records = readFolderRecords();
        for (int index = 0; index < records.length(); index++) {
            JSONObject folder = records.getJSONObject(index);
            if (id.equals(folder.optString("id"))) return folder;
        }
        return null;
    }

    private void scanDocuments(
        DocumentFile folder,
        String directoryId,
        String directoryName,
        String relativePath,
        int depth,
        int maxDepth,
        JSONArray models
    ) throws JSONException, IOException {
        DocumentFile[] entries = folder.listFiles();
        for (DocumentFile entry : entries) {
            String name = entry.getName();
            if (name == null) continue;
            if (entry.isFile() && name.toLowerCase(java.util.Locale.ROOT).endsWith(".gguf")) {
                String path = relativePath.isEmpty() ? name : relativePath + "/" + name;
                models.put(new JSObject()
                    .put("id", directoryId + ":" + path)
                    .put("directoryId", directoryId)
                    .put("directoryName", directoryName)
                    .put("name", name)
                    .put("relativePath", relativePath)
                    .put("size", Math.max(0, entry.length()))
                    .put("lastModified", Math.max(0, entry.lastModified())));
            } else if (entry.isDirectory() && depth < maxDepth && !name.startsWith(".")) {
                String path = relativePath.isEmpty() ? name : relativePath + "/" + name;
                scanDocuments(
                    entry,
                    directoryId,
                    directoryName,
                    path,
                    depth + 1,
                    maxDepth,
                    models
                );
            }
        }
    }

    private DocumentFile resolveModelDocument(JSONObject selection) throws IOException, JSONException {
        String directoryId = selection.getString("directoryId");
        String name = selection.getString("name");
        String relativePath = selection.getString("relativePath");
        String id = selection.getString("id");
        if (
            directoryId == null || name == null || relativePath == null || id == null
                || name.isEmpty() || name.contains("/") || name.contains("\\")
                || !name.toLowerCase(java.util.Locale.ROOT).endsWith(".gguf")
        ) {
            throw new IOException("Invalid GGUF model selection.");
        }
        String[] parts = relativePath.isEmpty() ? new String[0] : relativePath.split("/", -1);
        for (String part : parts) {
            if (part.isEmpty() || part.equals(".") || part.equals("..") || part.contains("\\")) {
                throw new IOException("Invalid model-file location.");
            }
        }
        String path = relativePath.isEmpty() ? name : relativePath + "/" + name;
        String expectedId = directoryId + ":" + path;
        if (!expectedId.equals(id)) throw new IOException("The model selection does not match the scanned folder.");

        JSONObject folder = findFolderRecord(directoryId);
        if (folder == null) throw new IOException("The model folder is no longer registered.");
        DocumentFile current = resolveFolderDocument(folder);
        for (String part : parts) {
            current = current.findFile(part);
            if (current == null || !current.isDirectory()) throw new IOException("The selected model path no longer exists.");
        }
        DocumentFile model = current.findFile(name);
        if (model == null || !model.isFile()) throw new IOException("The selected GGUF model file no longer exists.");
        return model;
    }

    private DocumentFile resolveFolderDocument(JSONObject folder) throws IOException, JSONException {
        Uri uri = Uri.parse(folder.getString("uri"));
        boolean hasReadPermission = false;
        for (UriPermission permission : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (uri.equals(permission.getUri()) && permission.isReadPermission()) {
                hasReadPermission = true;
                break;
            }
        }
        if (!hasReadPermission) throw new IOException("Folder access was revoked. Remove and add the model folder again.");

        DocumentFile document = DocumentFile.fromTreeUri(getContext(), uri);
        if (document == null || !document.isDirectory()) {
            throw new IOException("AIYA can no longer access the selected model folder.");
        }
        return document;
    }

    private File copyToCache(DocumentFile document, String modelId, long size) throws IOException {
        File directory = new File(getContext().getCacheDir(), "gguf");
        if (!directory.exists() && !directory.mkdirs()) throw new IOException("The temporary model folder could not be created.");
        File target = new File(directory, sha256(modelId) + ".gguf");
        if (target.exists() && target.length() == size) return target;
        if (directory.getUsableSpace() < size + 64L * 1024 * 1024) {
            throw new IOException("Not enough free storage to prepare this model for local inference.");
        }
        InputStream input = getContext().getContentResolver().openInputStream(document.getUri());
        if (input == null) throw new IOException("Android could not read the selected model file.");
        try (BufferedInputStream buffered = new BufferedInputStream(input);
             FileOutputStream output = new FileOutputStream(target)) {
            byte[] buffer = new byte[1024 * 1024];
            int read;
            while ((read = buffered.read(buffer)) != -1) output.write(buffer, 0, read);
            output.getFD().sync();
        }
        if (target.length() != size) {
            target.delete();
            throw new IOException("The model file could not be copied completely.");
        }
        return target;
    }

    private void validateOllamaSelection(JSONObject selection) throws IOException, JSONException {
        String name = selection.getString("name");
        String modelName = selection.getString("modelName");
        String serverId = selection.getString("serverId");
        normalizeBaseUrl(selection.getString("serverUrl"));
        String id = selection.getString("id");
        if (
            name == null || modelName == null || serverId == null || id == null
                || name.trim().isEmpty() || modelName.trim().isEmpty() || serverId.trim().isEmpty()
                || !id.equals("ollama:" + serverId + ":" + modelName)
        ) {
            throw new IOException("Invalid Ollama model selection.");
        }
    }

    private JSONObject requestJson(String baseUrl, String path, @Nullable JSONObject body, int timeoutMs)
        throws IOException, JSONException {
        String base = normalizeBaseUrl(baseUrl);
        HttpURLConnection connection = (HttpURLConnection) new URL(base + path).openConnection();
        connection.setConnectTimeout(Math.min(timeoutMs, 15000));
        connection.setReadTimeout(timeoutMs);
        connection.setRequestProperty("Accept", "application/json");
        if (body != null) {
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
        }

        try {
            int status = connection.getResponseCode();
            InputStream input = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            String text = readAll(input);
            if (status < 200 || status >= 300) {
                throw new IOException("Ollama at " + base + " returned HTTP " + status + errorDetail(text));
            }
            try {
                return new JSONObject(text);
            } catch (JSONException error) {
                throw new IOException("Ollama returned an invalid response.", error);
            }
        } finally {
            connection.disconnect();
        }
    }

    private String normalizeBaseUrl(String value) throws IOException {
        if (value == null || value.trim().isEmpty() || value.length() > 2048) {
            throw new IOException("Enter an Ollama server address.");
        }
        try {
            URI uri = URI.create(value.trim());
            String scheme = uri.getScheme();
            if (
                (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))
                    || uri.getHost() == null
                    || uri.getUserInfo() != null
                    || (uri.getPath() != null && !uri.getPath().isEmpty() && !"/".equals(uri.getPath()))
                    || uri.getQuery() != null
                    || uri.getFragment() != null
            ) {
                throw new IOException("Use an HTTP or HTTPS Ollama server address without a path, query, or credentials.");
            }
            return uri.getScheme() + "://" + uri.getRawAuthority();
        } catch (IllegalArgumentException error) {
            throw new IOException("Enter a complete server address such as http://192.168.1.20:11434.", error);
        }
    }

    private String readAll(@Nullable InputStream input) throws IOException {
        if (input == null) return "";
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
            StringBuilder contents = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) contents.append(line);
            return contents.toString();
        }
    }

    private String errorDetail(String text) {
        if (text == null || text.isEmpty()) return ".";
        try {
            String detail = new JSONObject(text).optString("error", text);
            return ": " + detail.substring(0, Math.min(500, detail.length()));
        } catch (JSONException error) {
            return ": " + text.substring(0, Math.min(500, text.length()));
        }
    }

    private ArrayList<JSONObject> readMessages(String key) throws IOException {
        SharedPreferences preferences = getContext().getSharedPreferences(chatPreferences, Activity.MODE_PRIVATE);
        String serialized = preferences.getString(sha256(key), "[]");
        try {
            JSONArray array = new JSONArray(serialized);
            ArrayList<JSONObject> messages = new ArrayList<>();
            for (int index = 0; index < array.length(); index++) {
                JSONObject message = array.optJSONObject(index);
                if (message == null) continue;
                String role = message.optString("role");
                if (
                    message.optString("id").isEmpty()
                        || (!"user".equals(role) && !"assistant".equals(role))
                        || !message.has("content")
                        || !message.has("createdAt")
                ) {
                    throw new IOException("Saved chat history contains invalid data.");
                }
                messages.add(message);
            }
            return messages;
        } catch (JSONException error) {
            throw new IOException("Saved chat history could not be loaded.", error);
        }
    }

    private ArrayList<JSONObject> readChatMessagesWithMigration(String chatKey, String legacyKey) throws IOException {
        ArrayList<JSONObject> messages = readMessages(chatKey);
        if (!messages.isEmpty()) {
            clearLegacyMessages(legacyKey);
            return messages;
        }
        ArrayList<JSONObject> legacyMessages = readMessages(legacyKey);
        if (!legacyMessages.isEmpty()) {
            JSONArray array = new JSONArray();
            for (JSONObject message : legacyMessages) array.put(message);
            boolean saved = getContext().getSharedPreferences(chatPreferences, Activity.MODE_PRIVATE)
                .edit()
                .putString(sha256(chatKey), array.toString())
                .remove(sha256(legacyKey))
                .commit();
            if (!saved) throw new IOException("The old chat history could not be securely migrated.");
            return legacyMessages;
        }
        clearLegacyMessages(legacyKey);
        return messages;
    }

    private void clearLegacyMessages(String legacyKey) throws IOException {
        boolean removed = getContext().getSharedPreferences(chatPreferences, Activity.MODE_PRIVATE)
            .edit()
            .remove(sha256(legacyKey))
            .commit();
        if (!removed) throw new IOException("The old chat history could not be removed from local storage.");
    }

    private void activateChat(ActiveModel model, String chatId, String legacyKey) throws IOException {
        String chatKey = androidChatKey(chatId);
        ArrayList<JSONObject> messages = readChatMessagesWithMigration(chatKey, legacyKey);
        model.conversationKey = chatKey;
        model.chatId = chatId;
        model.messages.clear();
        model.messages.addAll(messages);
    }

    private String androidChatKey(String chatId) {
        return "aiya-chat:" + chatId;
    }

    private boolean isValidChatId(String chatId) {
        return chatId != null
            && chatId.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");
    }

    private void saveMessages(String key, List<JSONObject> messages) {
        JSONArray array = new JSONArray();
        for (JSONObject message : messages) array.put(message);
        getContext().getSharedPreferences(chatPreferences, Activity.MODE_PRIVATE)
            .edit()
            .putString(sha256(key), array.toString())
            .apply();
    }

    private JSONObject message(String id, String role, String content, long createdAt) {
        return new JSObject()
            .put("id", id)
            .put("role", role)
            .put("content", content)
            .put("createdAt", createdAt);
    }

    private String messageContentWithContext(JSONObject message) throws JSONException {
        String content = message.getString("content");
        String context = message.optString("context", "");
        return context.isEmpty() ? content : content + "\n\n" + context;
    }

    private ArrayList<String> validateChatImages(JSONArray images) throws IOException {
        if (images.length() > 4) throw new IOException("Attach up to four images to one message.");
        ArrayList<String> values = new ArrayList<>();
        long totalLength = 0;
        for (int index = 0; index < images.length(); index++) {
            Object value = images.opt(index);
            if (!(value instanceof String)) throw new IOException("An image attachment is invalid.");
            String encoded = (String) value;
            totalLength += encoded.length();
            if (
                encoded.isEmpty()
                    || encoded.length() > 4_000_000
                    || !encoded.matches("[A-Za-z0-9+/]+={0,2}")
                    || totalLength > 12_000_000
            ) {
                throw new IOException("An image attachment exceeds AIYA's supported size.");
            }
            values.add(encoded);
        }
        return values;
    }

    private void validateChatAttachments(JSONArray attachments) throws IOException {
        for (int index = 0; index < attachments.length(); index++) {
            JSONObject attachment = attachments.optJSONObject(index);
            if (attachment == null) throw new IOException("An attachment summary is invalid.");

            String name = attachment.optString("name", "");
            String type = attachment.optString("type", "");
            String kind = attachment.optString("kind", "");
            Object sizeValue = attachment.opt("size");
            if (
                name.isEmpty()
                    || name.length() > 255
                    || type.length() > 128
                    || !("document".equals(kind)
                        || "image".equals(kind)
                        || "audio".equals(kind)
                        || "video".equals(kind)
                        || "unsupported".equals(kind))
                    || !(sizeValue instanceof Number)
                    || !Double.isFinite(((Number) sizeValue).doubleValue())
                    || ((Number) sizeValue).doubleValue() < 0
                    || ((Number) sizeValue).doubleValue() > 30 * 1024 * 1024
            ) {
                throw new IOException("An attachment summary is invalid.");
            }

            Object transcript = attachment.opt("transcript");
            Object note = attachment.opt("note");
            if (
                (transcript != null && !(transcript instanceof String))
                    || (transcript instanceof String && ((String) transcript).length() > 12_000)
                    || (note != null && !(note instanceof String))
                    || (note instanceof String && ((String) note).length() > 500)
            ) {
                throw new IOException("An attachment summary exceeds AIYA's supported limits.");
            }
        }
    }

    private String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder(digest.length * 2);
            for (byte item : digest) result.append(String.format(java.util.Locale.ROOT, "%02x", item));
            return result.toString();
        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 is unavailable on this device.", error);
        }
    }

    private static final class ActiveModel {
        final String source;
        final String modelId;
        final String name;
        final String modelName;
        final String serverUrl;
        String conversationKey;
        String chatId;
        final int contextSize;
        final ArrayList<JSONObject> messages = new ArrayList<>();
        final long nativeHandle;
        File cachedModel;

        ActiveModel(
            String source,
            String modelId,
            String name,
            @Nullable String modelName,
            @Nullable String serverUrl,
            String conversationKey,
            long nativeHandle
        ) {
            this.source = source;
            this.modelId = modelId;
            this.name = name;
            this.modelName = modelName;
            this.serverUrl = serverUrl;
            this.conversationKey = conversationKey;
            this.contextSize = "gguf".equals(source) ? defaultContextSize : 0;
            this.nativeHandle = nativeHandle;
        }
    }

    private static final class Generation {
        final String requestId;
        final ActiveModel model;
        final ArrayList<String> images;
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        final CountDownLatch finished = new CountDownLatch(1);
        volatile HttpURLConnection connection;

        Generation(String requestId, ActiveModel model, ArrayList<String> images) {
            this.requestId = requestId;
            this.model = model;
            this.images = images;
        }
    }

    private static final class NetworkAddress {
        final String interfaceName;
        final String address;

        NetworkAddress(String interfaceName, String address) {
            this.interfaceName = interfaceName;
            this.address = address;
        }
    }
}
