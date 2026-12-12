package com.hans.voicetyper.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "VoiceBridge",
    permissions = {
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        ),
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class VoiceBridgePlugin extends Plugin {
    /** How long the recognizer stays alive after stopListening() so its final result can land. */
    private static final long FINAL_RESULT_GRACE_MS = 1800L;
    /** Gap between utterances before the next recognition session starts. */
    private static final long CONTINUOUS_RESTART_MS = 140L;
    /** Re-arms a continuous session if the service goes quiet without a callback. */
    private static final long WATCHDOG_INTERVAL_MS = 4000L;
    /** Duplicate finals arrive within this window; real repeats land later. */
    private static final long DUPLICATE_WINDOW_MS = 900L;
    private static final long ERROR_NOTICE_INTERVAL_MS = 8000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer speechRecognizer;
    private String activeLanguage = "sw-TZ";
    private boolean continuousMode = false;
    private boolean recognizerActive = false;
    private boolean listening = false;
    private int restartAttempt = 0;
    private long lastErrorNoticeAtMs = 0L;

    // Partials are real user speech. When the service fails to promote them to a
    // final result we emit the last one rather than discarding the utterance.
    private String lastPartialText = "";
    private String lastEmittedText = "";
    private long lastEmittedAtMs = 0L;
    private Runnable pendingDestroy;

    private final Runnable watchdogRunnable = new Runnable() {
        @Override
        public void run() {
            if (!recognizerActive || !continuousMode) return;
            if (!listening) {
                ensureRecognizerAndListen();
            }
            mainHandler.postDelayed(this, WATCHDOG_INTERVAL_MS);
        }
    };

    private final AtomicBoolean micStreaming = new AtomicBoolean(false);
    private Thread micThread;

    @PluginMethod
    public void requestAudioPermissions(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermCallback");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermCallback");
            return;
        }
        resolvePermissionStatus(call);
    }

    @PermissionCallback
    private void microphonePermCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermCallback");
            return;
        }
        resolvePermissionStatus(call);
    }

    @PermissionCallback
    private void notificationPermCallback(PluginCall call) {
        resolvePermissionStatus(call);
    }

    private void resolvePermissionStatus(PluginCall call) {
        boolean recordAudio = ContextCompat.checkSelfPermission(
            getContext(), Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED;

        boolean notifications = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;

        JSObject ret = new JSObject();
        ret.put("granted", recordAudio);
        ret.put("recordAudio", recordAudio);
        ret.put("notifications", notifications);
        call.resolve(ret);
    }

    @PluginMethod
    public void startForegroundService(PluginCall call) {
        String title = call.getString("title", "VoiceTyperPC Bridge Active");
        String mode = call.getString("mode", "typer");

        Intent serviceIntent = new Intent(getContext(), VoiceBridgeService.class);
        serviceIntent.putExtra(VoiceBridgeService.EXTRA_TITLE, title);
        serviceIntent.putExtra(VoiceBridgeService.EXTRA_MODE, mode);
        ContextCompat.startForegroundService(getContext(), serviceIntent);

        JSObject ret = new JSObject();
        ret.put("active", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopForegroundService(PluginCall call) {
        Intent serviceIntent = new Intent(getContext(), VoiceBridgeService.class);
        getContext().stopService(serviceIntent);

        JSObject ret = new JSObject();
        ret.put("active", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void startSpeechRecognizer(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            call.reject("RECORD_AUDIO permission not granted");
            return;
        }

        activeLanguage = call.getString("language", "sw-TZ");
        continuousMode = Boolean.TRUE.equals(call.getBoolean("continuous", false));
        recognizerActive = true;

        mainHandler.post(() -> {
            cancelPendingDestroy();
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                recognizerActive = false;
                call.reject("Android SpeechRecognizer is unavailable on this device.");
                return;
            }
            lastPartialText = "";
            lastEmittedText = "";
            lastEmittedAtMs = 0L;
            restartAttempt = 0;
            lastErrorNoticeAtMs = 0L;
            ensureRecognizerAndListen();
            scheduleWatchdog();
            call.resolve();
        });
    }

    @PluginMethod
    public void stopSpeechRecognizer(PluginCall call) {
        recognizerActive = false;
        continuousMode = false;
        mainHandler.post(() -> {
            mainHandler.removeCallbacks(watchdogRunnable);
            // Never destroy straight after stopListening(): the service needs a
            // moment to deliver onResults/onError for the audio it already has.
            if (speechRecognizer != null) {
                try {
                    if (listening) {
                        speechRecognizer.stopListening();
                        listening = false;
                    }
                } catch (Exception ignored) {
                }
            }
            scheduleDestroy(FINAL_RESULT_GRACE_MS);
            call.resolve();
        });
    }

    private void scheduleWatchdog() {
        mainHandler.removeCallbacks(watchdogRunnable);
        if (recognizerActive && continuousMode) {
            mainHandler.postDelayed(watchdogRunnable, WATCHDOG_INTERVAL_MS);
        }
    }

    /** Reopens the recognizer after a session ended, with capped backoff. */
    private void restartListening(long delayMs) {
        mainHandler.postDelayed(() -> {
            if (!recognizerActive || !continuousMode || listening) return;
            ensureRecognizerAndListen();
        }, delayMs);
    }

    private long nextRestartDelay() {
        restartAttempt = Math.min(restartAttempt + 1, 6);
        long delay = 180L << Math.min(restartAttempt - 1, 4);
        return Math.min(3000L, delay);
    }

    private void ensureRecognizerAndListen() {
        if (!recognizerActive) return;
        cancelPendingDestroy();

        if (speechRecognizer == null) {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    restartAttempt = 0;
                }

                @Override
                public void onBeginningOfSpeech() {}

                @Override
                public void onRmsChanged(float rmsdB) {
                    int normalized = Math.max(0, Math.min(100, Math.round((rmsdB + 2f) * 8.5f)));
                    JSObject data = new JSObject();
                    data.put("level", normalized);
                    notifyListeners("speechRms", data);
                }

                @Override
                public void onBufferReceived(byte[] buffer) {}

                @Override
                public void onEndOfSpeech() {}

                @Override
                public void onError(int error) {
                    listening = false;
                    boolean softFailure = (error == SpeechRecognizer.ERROR_NO_MATCH
                        || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT);

                    if (softFailure) {
                        boolean salvaged = emitSalvagedPartial();
                        if (recognizerActive && continuousMode) {
                            restartListening(CONTINUOUS_RESTART_MS);
                            return;
                        }
                        if (salvaged) return;

                        notifySpeechError(
                            error,
                            error == SpeechRecognizer.ERROR_NO_MATCH
                                ? "Heard audio but no words matched. Hold the circle, speak, then release."
                                : "No speech detected. Hold the circle and speak."
                        );
                        return;
                    }

                    if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) {
                        // Busy is a timing collision, not a dead recognizer.
                        if (recognizerActive && continuousMode) {
                            restartListening(nextRestartDelay());
                            return;
                        }
                        resetRecognizer();
                        notifySpeechError(error, mapSpeechError(error));
                        return;
                    }

                    if (error == SpeechRecognizer.ERROR_CLIENT) {
                        if (!recognizerActive) {
                            // stopListening() raced with a session that had already
                            // finished. That is teardown noise, not a user failure.
                            emitSalvagedPartial();
                            return;
                        }
                        resetRecognizer();
                        if (continuousMode) {
                            restartListening(nextRestartDelay());
                            if (restartAttempt < 3) return;
                        }
                        notifySpeechError(error, mapSpeechError(error));
                        return;
                    }

                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        recognizerActive = false;
                        continuousMode = false;
                        mainHandler.removeCallbacks(watchdogRunnable);
                    } else if (recognizerActive && continuousMode) {
                        restartListening(nextRestartDelay());
                        if (restartAttempt < 3) return;
                    }

                    notifySpeechError(error, mapSpeechError(error));
                }

                @Override
                public void onResults(Bundle results) {
                    listening = false;
                    restartAttempt = 0;
                    ArrayList<String> matches =
                        results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : null;
                    if (text != null && !text.trim().isEmpty()) {
                        lastPartialText = "";
                        emitResult(text);
                    } else {
                        emitSalvagedPartial();
                    }
                    if (recognizerActive && continuousMode) {
                        restartListening(CONTINUOUS_RESTART_MS);
                    }
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    ArrayList<String> matches =
                        partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (matches != null && !matches.isEmpty()) {
                        String text = matches.get(0);
                        if (text == null || text.trim().isEmpty()) return;
                        lastPartialText = text.trim();
                        JSObject res = new JSObject();
                        res.put("text", text);
                        notifyListeners("speechPartial", res);
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {}
            });
        }

        startListeningIntent();
    }

    private void startListeningIntent() {
        if (!recognizerActive || speechRecognizer == null) return;
        if (listening) return;
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, activeLanguage);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, activeLanguage);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        // Long silence budgets keep one session open through natural pauses and
        // long utterances for BOTH push-to-talk and hands-free. Without these
        // the engine defaults to ~1.5s and cuts the user off mid-sentence.
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 10000L);
        intent.putExtra(
            RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS,
            5000L
        );
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 500L);
        try {
            speechRecognizer.startListening(intent);
            listening = true;
        } catch (Exception ignored) {
            listening = false;
        }
    }

    /** Emits a transcript once, suppressing the duplicate that a late final result would cause. */
    private void emitResult(String text) {
        if (text == null) return;
        String trimmed = text.trim();
        if (trimmed.isEmpty()) return;

        long now = SystemClock.elapsedRealtime();
        if (trimmed.equals(lastEmittedText) && (now - lastEmittedAtMs) < DUPLICATE_WINDOW_MS) return;

        lastEmittedText = trimmed;
        lastEmittedAtMs = now;
        JSObject res = new JSObject();
        res.put("text", trimmed);
        notifyListeners("speechResult", res);
    }

    private void notifySpeechError(int code, String message) {
        if (continuousMode) {
            long now = SystemClock.elapsedRealtime();
            if (now - lastErrorNoticeAtMs < ERROR_NOTICE_INTERVAL_MS) return;
            lastErrorNoticeAtMs = now;
        }
        JSObject err = new JSObject();
        err.put("code", code);
        err.put("message", message);
        notifyListeners("speechError", err);
    }

    /** @return true when a stored partial was actually delivered. */
    private boolean emitSalvagedPartial() {
        String salvaged = lastPartialText;
        lastPartialText = "";
        if (salvaged.isEmpty()) return false;
        emitResult(salvaged);
        return true;
    }

    private void resetRecognizer() {
        listening = false;
        if (speechRecognizer != null) {
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {
            }
            speechRecognizer = null;
        }
    }

    private void scheduleDestroy(long delayMs) {
        cancelPendingDestroy();
        pendingDestroy = () -> {
            pendingDestroy = null;
            // The service stayed silent after stopListening(); the partial is all we have.
            emitSalvagedPartial();
            resetRecognizer();
        };
        mainHandler.postDelayed(pendingDestroy, delayMs);
    }

    private void cancelPendingDestroy() {
        if (pendingDestroy != null) {
            mainHandler.removeCallbacks(pendingDestroy);
            pendingDestroy = null;
        }
    }

    private String mapSpeechError(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "Audio recording error.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Network speech error; check connection or offline pack.";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Microphone permission is required.";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "No speech matched.";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "Speech input timed out.";
            default:
                return "Speech recognition error (" + code + ").";
        }
    }

    @PluginMethod
    public void startDirectMic(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            call.reject("RECORD_AUDIO permission not granted");
            return;
        }
        if (micStreaming.get()) {
            call.resolve();
            return;
        }

        final int sampleRate = call.getInt("sampleRate", 16000);
        final int minBuffer = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        );
        final int bufferSize = Math.max(minBuffer, 1280);

        micStreaming.set(true);
        micThread = new Thread(() -> {
            Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
            AudioRecord recorder = null;
            try {
                recorder = new AudioRecord(
                    MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                );
                if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                    micStreaming.set(false);
                    return;
                }

                byte[] frame = new byte[640]; // 20ms at 16kHz 16-bit mono
                recorder.startRecording();
                while (micStreaming.get()) {
                    int read = recorder.read(frame, 0, frame.length);
                    if (read > 0) {
                        int level = computePcmLevel(frame, read);
                        String encoded = Base64.encodeToString(frame, 0, read, Base64.NO_WRAP);
                        JSObject data = new JSObject();
                        data.put("base64Pcm", encoded);
                        data.put("level", level);
                        notifyListeners("pcmChunk", data);
                    }
                }
            } catch (SecurityException ignored) {
                micStreaming.set(false);
            } finally {
                if (recorder != null) {
                    try {
                        recorder.stop();
                        recorder.release();
                    } catch (Exception ignored) {
                    }
                }
            }
        }, "VoiceBridgeMicThread");
        micThread.start();
        call.resolve();
    }

    @PluginMethod
    public void stopDirectMic(PluginCall call) {
        micStreaming.set(false);
        if (micThread != null) {
            try {
                micThread.join(300);
            } catch (InterruptedException ignored) {
            }
            micThread = null;
        }
        call.resolve();
    }

    private int computePcmLevel(byte[] pcmBytes, int length) {
        long sumSquares = 0;
        int samples = length / 2;
        if (samples == 0) return 0;
        for (int i = 0; i < length - 1; i += 2) {
            short sample = (short) ((pcmBytes[i] & 0xFF) | (pcmBytes[i + 1] << 8));
            double norm = sample / 32768.0;
            sumSquares += (long) (norm * norm * 1000000);
        }
        double rms = Math.sqrt((sumSquares / (double) samples) / 1000000.0);
        double db = 20.0 * Math.log10(Math.max(rms, 1e-5));
        int pct = (int) Math.round(((db + 55.0) / 55.0) * 100.0);
        return Math.max(0, Math.min(100, pct));
    }

    @Override
    protected void handleOnDestroy() {
        recognizerActive = false;
        continuousMode = false;
        micStreaming.set(false);
        mainHandler.removeCallbacks(watchdogRunnable);
        cancelPendingDestroy();
        resetRecognizer();
        super.handleOnDestroy();
    }
}
