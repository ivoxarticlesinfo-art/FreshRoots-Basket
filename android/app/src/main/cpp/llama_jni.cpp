#include <jni.h>

#include "llama.h"

#include <algorithm>
#include <atomic>
#include <climits>
#include <cstdint>
#include <cstdlib>
#include <mutex>
#include <string>
#include <vector>

namespace {

struct Runtime {
    llama_model * model = nullptr;
    llama_context * context = nullptr;
    const llama_vocab * vocab = nullptr;
    std::atomic<bool> cancelled{false};
    uint32_t context_size = 0;
};

std::once_flag backend_init_flag;

std::string to_utf8(JNIEnv * env, jstring value) {
    if (value == nullptr) return {};

    const jchar * chars = env->GetStringChars(value, nullptr);
    if (chars == nullptr) return {};

    const jsize length = env->GetStringLength(value);
    std::string result;
    result.reserve(static_cast<size_t>(length) * 3);
    for (jsize index = 0; index < length; ++index) {
        uint32_t codepoint = chars[index];
        if (codepoint >= 0xD800 && codepoint <= 0xDBFF && index + 1 < length) {
            const uint32_t next = chars[index + 1];
            if (next >= 0xDC00 && next <= 0xDFFF) {
                codepoint = 0x10000 + ((codepoint - 0xD800) << 10) + (next - 0xDC00);
                ++index;
            }
        }
        if (codepoint >= 0xD800 && codepoint <= 0xDFFF) codepoint = 0xFFFD;

        if (codepoint <= 0x7F) {
            result.push_back(static_cast<char>(codepoint));
        } else if (codepoint <= 0x7FF) {
            result.push_back(static_cast<char>(0xC0 | (codepoint >> 6)));
            result.push_back(static_cast<char>(0x80 | (codepoint & 0x3F)));
        } else if (codepoint <= 0xFFFF) {
            result.push_back(static_cast<char>(0xE0 | (codepoint >> 12)));
            result.push_back(static_cast<char>(0x80 | ((codepoint >> 6) & 0x3F)));
            result.push_back(static_cast<char>(0x80 | (codepoint & 0x3F)));
        } else {
            result.push_back(static_cast<char>(0xF0 | (codepoint >> 18)));
            result.push_back(static_cast<char>(0x80 | ((codepoint >> 12) & 0x3F)));
            result.push_back(static_cast<char>(0x80 | ((codepoint >> 6) & 0x3F)));
            result.push_back(static_cast<char>(0x80 | (codepoint & 0x3F)));
        }
    }

    env->ReleaseStringChars(value, chars);
    return result;
}

jstring to_java_string(JNIEnv * env, const char * bytes, size_t length) {
    std::vector<jchar> chars;
    chars.reserve(length);

    for (size_t index = 0; index < length;) {
        const uint8_t first = static_cast<uint8_t>(bytes[index]);
        uint32_t codepoint = 0xFFFD;
        size_t count = 1;
        if (first <= 0x7F) {
            codepoint = first;
        } else if ((first & 0xE0) == 0xC0 && index + 1 < length) {
            codepoint = ((first & 0x1F) << 6) | (static_cast<uint8_t>(bytes[index + 1]) & 0x3F);
            count = 2;
        } else if ((first & 0xF0) == 0xE0 && index + 2 < length) {
            codepoint = ((first & 0x0F) << 12)
                | ((static_cast<uint8_t>(bytes[index + 1]) & 0x3F) << 6)
                | (static_cast<uint8_t>(bytes[index + 2]) & 0x3F);
            count = 3;
        } else if ((first & 0xF8) == 0xF0 && index + 3 < length) {
            codepoint = ((first & 0x07) << 18)
                | ((static_cast<uint8_t>(bytes[index + 1]) & 0x3F) << 12)
                | ((static_cast<uint8_t>(bytes[index + 2]) & 0x3F) << 6)
                | (static_cast<uint8_t>(bytes[index + 3]) & 0x3F);
            count = 4;
        }

        if (codepoint <= 0xFFFF) {
            chars.push_back(static_cast<jchar>(codepoint));
        } else {
            codepoint -= 0x10000;
            chars.push_back(static_cast<jchar>(0xD800 | (codepoint >> 10)));
            chars.push_back(static_cast<jchar>(0xDC00 | (codepoint & 0x3FF)));
        }
        index += count;
    }

    return env->NewString(chars.data(), static_cast<jsize>(chars.size()));
}

void throw_java_exception(JNIEnv * env, const char * message) {
    jclass exception_class = env->FindClass("java/lang/IllegalStateException");
    if (exception_class != nullptr) env->ThrowNew(exception_class, message);
}

std::vector<std::string> get_string_array(JNIEnv * env, jobjectArray values) {
    const jsize count = env->GetArrayLength(values);
    std::vector<std::string> result;
    result.reserve(static_cast<size_t>(count));

    for (jsize index = 0; index < count; ++index) {
        auto value = static_cast<jstring>(env->GetObjectArrayElement(values, index));
        result.push_back(to_utf8(env, value));
        env->DeleteLocalRef(value);
    }
    return result;
}

bool format_prompt(
    Runtime * runtime,
    const std::vector<std::string> & roles,
    const std::vector<std::string> & contents,
    size_t first_history_message,
    std::string & result
) {
    std::vector<llama_chat_message> messages;
    messages.reserve(roles.size() + 1);
    messages.push_back({"system", "You are a helpful assistant."});
    for (size_t index = first_history_message; index < roles.size(); ++index) {
        if (roles[index] == "system") continue;
        messages.push_back({roles[index].c_str(), contents[index].c_str()});
    }

    const char * chat_template = llama_model_chat_template(runtime->model, nullptr);
    auto use_plain_template = [&messages, &result]() {
        result.clear();
        for (const auto & message : messages) {
            result.append(message.role).append(": ").append(message.content).push_back('\n');
        }
        result.append("assistant: ");
    };
    if (chat_template == nullptr || chat_template[0] == '\0') {
        use_plain_template();
        return true;
    }

    size_t capacity = 4096;
    for (const auto & message : messages) {
        capacity += std::char_traits<char>::length(message.role);
        capacity += std::char_traits<char>::length(message.content) * 2;
    }
    if (capacity > 4 * 1024 * 1024) return false;
    std::vector<char> buffer(capacity);
    int32_t length = llama_chat_apply_template(
        chat_template,
        messages.data(),
        messages.size(),
        true,
        buffer.data(),
        static_cast<int32_t>(buffer.size())
    );
    if (length < 0) {
        use_plain_template();
        return true;
    }
    if (static_cast<size_t>(length) >= buffer.size()) {
        if (length > 4 * 1024 * 1024) return false;
        buffer.resize(static_cast<size_t>(length) + 1);
        length = llama_chat_apply_template(
            chat_template,
            messages.data(),
            messages.size(),
            true,
            buffer.data(),
            static_cast<int32_t>(buffer.size())
        );
    }
    if (length < 0 || static_cast<size_t>(length) >= buffer.size()) return false;
    result.assign(buffer.data(), static_cast<size_t>(length));
    return true;
}

std::vector<llama_token> tokenize_prompt(Runtime * runtime, const std::string & prompt) {
    const auto needed = llama_tokenize(
        runtime->vocab,
        prompt.data(),
        static_cast<int32_t>(prompt.size()),
        nullptr,
        0,
        true,
        true
    );
    if (needed == INT32_MIN) return {};

    std::vector<llama_token> tokens(static_cast<size_t>(std::abs(needed)));
    const auto count = llama_tokenize(
        runtime->vocab,
        prompt.data(),
        static_cast<int32_t>(prompt.size()),
        tokens.data(),
        static_cast<int32_t>(tokens.size()),
        true,
        true
    );
    if (count < 0) return {};
    tokens.resize(static_cast<size_t>(count));
    return tokens;
}

std::vector<size_t> decode_complete_utf8_prefix(const std::string & value) {
    std::vector<size_t> result;
    size_t index = 0;
    while (index < value.size()) {
        const uint8_t first = static_cast<uint8_t>(value[index]);
        size_t count = 1;
        if (first >= 0xC2 && first <= 0xDF) count = 2;
        else if (first >= 0xE0 && first <= 0xEF) count = 3;
        else if (first >= 0xF0 && first <= 0xF4) count = 4;
        if (index + count > value.size()) break;

        bool continuation_bytes_valid = true;
        for (size_t offset = 1; offset < count; ++offset) {
            if ((static_cast<uint8_t>(value[index + offset]) & 0xC0) != 0x80) {
                continuation_bytes_valid = false;
                break;
            }
        }
        if (!continuation_bytes_valid) count = 1;
        index += count;
        result.push_back(index);
    }
    return result;
}

void emit_text(JNIEnv * env, jobject listener, jmethodID callback, const std::string & text) {
    if (text.empty()) return;
    jstring token = to_java_string(env, text.data(), text.size());
    if (token == nullptr) return;
    env->CallVoidMethod(listener, callback, token);
    env->DeleteLocalRef(token);
}

} // namespace

extern "C" JNIEXPORT jlong JNICALL
Java_com_aiya_mobile_LocalLlama_nativeLoadModel(
    JNIEnv * env,
    jclass,
    jstring model_path,
    jint requested_context_size,
    jint requested_threads
) {
    std::call_once(backend_init_flag, llama_backend_init);
    const std::string path = to_utf8(env, model_path);
    if (path.empty()) {
        throw_java_exception(env, "The selected GGUF model path is empty.");
        return 0;
    }

    auto runtime = new Runtime();
    auto model_params = llama_model_default_params();
    model_params.n_gpu_layers = 0;
    model_params.load_mode = LLAMA_LOAD_MODE_MMAP;
    runtime->model = llama_model_load_from_file(path.c_str(), model_params);
    if (runtime->model == nullptr) {
        delete runtime;
        throw_java_exception(env, "The GGUF model could not be opened. Check its format and available memory.");
        return 0;
    }

    runtime->context_size = static_cast<uint32_t>(std::max(512, requested_context_size));
    const int32_t threads = std::max(1, requested_threads);
    auto context_params = llama_context_default_params();
    context_params.n_ctx = runtime->context_size;
    context_params.n_batch = std::min<uint32_t>(runtime->context_size, 512);
    context_params.n_ubatch = std::min<uint32_t>(context_params.n_batch, 256);
    context_params.n_threads = threads;
    context_params.n_threads_batch = threads;
    runtime->context = llama_init_from_model(runtime->model, context_params);
    if (runtime->context == nullptr) {
        llama_model_free(runtime->model);
        delete runtime;
        throw_java_exception(env, "The GGUF model could not allocate its inference context. Try a smaller model.");
        return 0;
    }
    runtime->vocab = llama_model_get_vocab(runtime->model);
    return reinterpret_cast<jlong>(runtime);
}

extern "C" JNIEXPORT void JNICALL
Java_com_aiya_mobile_LocalLlama_nativeUnloadModel(JNIEnv *, jclass, jlong handle) {
    auto runtime = reinterpret_cast<Runtime *>(handle);
    if (runtime == nullptr) return;
    runtime->cancelled.store(true);
    llama_free(runtime->context);
    llama_model_free(runtime->model);
    delete runtime;
}

extern "C" JNIEXPORT void JNICALL
Java_com_aiya_mobile_LocalLlama_nativeStop(JNIEnv *, jclass, jlong handle) {
    auto runtime = reinterpret_cast<Runtime *>(handle);
    if (runtime != nullptr) runtime->cancelled.store(true);
}

extern "C" JNIEXPORT void JNICALL
Java_com_aiya_mobile_LocalLlama_nativeResetStop(JNIEnv *, jclass, jlong handle) {
    auto runtime = reinterpret_cast<Runtime *>(handle);
    if (runtime != nullptr) runtime->cancelled.store(false);
}

extern "C" JNIEXPORT void JNICALL
Java_com_aiya_mobile_LocalLlama_nativeGenerate(
    JNIEnv * env,
    jclass,
    jlong handle,
    jobjectArray roles_array,
    jobjectArray contents_array,
    jint max_tokens,
    jfloat temperature,
    jobject listener
) {
    auto runtime = reinterpret_cast<Runtime *>(handle);
    if (runtime == nullptr || listener == nullptr) {
        throw_java_exception(env, "The GGUF model is not loaded.");
        return;
    }

    if (runtime->cancelled.load()) return;
    const auto roles = get_string_array(env, roles_array);
    const auto contents = get_string_array(env, contents_array);
    if (roles.size() != contents.size() || roles.empty()) {
        throw_java_exception(env, "The chat history is invalid.");
        return;
    }

    std::string prompt;
    std::vector<llama_token> prompt_tokens;
    size_t first_history_message = 0;
    if (roles.size() > 2) {
        first_history_message = std::max<size_t>(1, roles.size() - 16);
        if (first_history_message % 2 == 0) --first_history_message;
    }
    while (first_history_message < roles.size()) {
        if (!format_prompt(runtime, roles, contents, first_history_message, prompt)) {
            throw_java_exception(env, "This GGUF model's chat template is not supported.");
            return;
        }
        prompt_tokens = tokenize_prompt(runtime, prompt);
        if (prompt_tokens.empty()) {
            throw_java_exception(env, "The prompt could not be tokenized for this model.");
            return;
        }
        if (prompt_tokens.size() < runtime->context_size || first_history_message + 1 >= roles.size()) break;
        first_history_message = std::min(first_history_message + 2, roles.size() - 1);
    }
    if (prompt_tokens.size() >= runtime->context_size) {
        throw_java_exception(env, "The latest message is too long for this model's context window.");
        return;
    }

    llama_memory_clear(llama_get_memory(runtime->context), true);
    const uint32_t batch_size = llama_n_batch(runtime->context);
    for (size_t offset = 0; offset < prompt_tokens.size(); offset += batch_size) {
        if (runtime->cancelled.load()) return;
        const auto count = static_cast<int32_t>(std::min<size_t>(batch_size, prompt_tokens.size() - offset));
        auto batch = llama_batch_get_one(prompt_tokens.data() + offset, count);
        const int32_t result = llama_decode(runtime->context, batch);
        if (result != 0) {
            throw_java_exception(env, "The model could not process the chat prompt. Try a shorter conversation.");
            return;
        }
    }

    jclass listener_class = env->GetObjectClass(listener);
    jmethodID callback = env->GetMethodID(listener_class, "onToken", "(Ljava/lang/String;)V");
    if (callback == nullptr) return;
    auto sampler = llama_sampler_chain_init(llama_sampler_chain_default_params());
    if (sampler == nullptr) {
        throw_java_exception(env, "The model could not initialize text sampling.");
        return;
    }
    llama_sampler_chain_add(sampler, llama_sampler_init_top_k(40));
    llama_sampler_chain_add(sampler, llama_sampler_init_top_p(0.9f, 1));
    llama_sampler_chain_add(sampler, llama_sampler_init_temp(temperature));
    llama_sampler_chain_add(sampler, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

    std::string pending_text;
    const int32_t output_limit = std::min<int32_t>(
        std::max<int32_t>(1, max_tokens),
        static_cast<int32_t>(runtime->context_size - prompt_tokens.size())
    );
    for (int32_t index = 0; index < output_limit && !runtime->cancelled.load(); ++index) {
        llama_token token = llama_sampler_sample(sampler, runtime->context, -1);
        if (token == LLAMA_TOKEN_NULL) {
            throw_java_exception(env, "The model could not sample a response token.");
            break;
        }
        if (llama_vocab_is_eog(runtime->vocab, token)) break;

        char piece[256];
        const int32_t piece_length = llama_token_to_piece(runtime->vocab, token, piece, sizeof(piece), 0, true);
        if (piece_length < 0) {
            throw_java_exception(env, "A generated token could not be decoded.");
            break;
        }
        pending_text.append(piece, static_cast<size_t>(piece_length));
        const auto boundaries = decode_complete_utf8_prefix(pending_text);
        if (!boundaries.empty()) {
            const size_t complete_length = boundaries.back();
            emit_text(env, listener, callback, pending_text.substr(0, complete_length));
            pending_text.erase(0, complete_length);
            if (env->ExceptionCheck()) break;
        }

        auto batch = llama_batch_get_one(&token, 1);
        if (llama_decode(runtime->context, batch) != 0) {
            throw_java_exception(env, "The model could not continue generating a response.");
            break;
        }
    }
    if (!pending_text.empty() && !env->ExceptionCheck()) emit_text(env, listener, callback, pending_text);
    llama_sampler_free(sampler);
}
