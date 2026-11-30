package com.muse.music;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Size;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends BridgeActivity {
    public static final int REQUEST_STORAGE_PERMISSION = 102;
    private static MainActivity instance;
    private static volatile boolean jsAudioActive = false;
    private BroadcastReceiver screenOffReceiver;
    private volatile boolean awaitingInstallPermission = false;
    private volatile String pendingUpdateApkPath = null;
    private final AtomicBoolean isDownloadingUpdate = new AtomicBoolean(false);

    public static void dispatchUpdateEvent(final JSONObject detail) {
        if (instance != null && instance.getBridge() != null && instance.getBridge().getWebView() != null) {
            final String payload = detail != null ? detail.toString() : "{}";
            instance.runOnUiThread(() -> {
                try {
                    String js = "window.dispatchEvent(new CustomEvent('muse-update-event', { detail: " + payload + " }));";
                    instance.getBridge().getWebView().evaluateJavascript(js, null);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }
    }

    public static MainActivity getInstance() {
        return instance;
    }

    public static void dispatchMediaAction(final String action) {
        if (instance != null && instance.getBridge() != null && instance.getBridge().getWebView() != null) {
            instance.runOnUiThread(() -> {
                try {
                    String js = "window.dispatchEvent(new CustomEvent('native-media-action', { detail: { action: '" + action + "' } }));";
                    instance.getBridge().getWebView().evaluateJavascript(js, null);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }
    }

    public static void dispatchSeekAction(final double seconds) {
        if (instance != null && instance.getBridge() != null && instance.getBridge().getWebView() != null) {
            instance.runOnUiThread(() -> {
                try {
                    String js = "window.dispatchEvent(new CustomEvent('native-media-action', { detail: { action: 'seek', position: " + seconds + " } }));";
                    instance.getBridge().getWebView().evaluateJavascript(js, null);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        instance = this;

        // Configure Edge-to-Edge & Light Status/Nav Bar Icons for Ceramic #EBEBE9 Theme
        try {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (insetsController != null) {
                insetsController.setAppearanceLightStatusBars(true);
                insetsController.setAppearanceLightNavigationBars(true);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        // Request POST_NOTIFICATIONS for Android 13+ so Foreground Service & lockscreen controls can display
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 101);
            }
        }

        // Delegate Back button / edge-swipe to WebView UI stack first; minimize to background only at root
        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                handleBackNavigation();
            }
        });

        try {
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                WebSettings settings = webView.getSettings();
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
                settings.setJavaScriptEnabled(true);
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                // Set Desktop Chrome User-Agent so YouTube runs full desktop player without mobile background pause restrictions
                settings.setUserAgentString("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36");

                // Inject Native Music Bridge for Dynamic Island & Foreground Service
                webView.addJavascriptInterface(new MusicBridge(this), "AndroidMusicBridge");

                // Forward native system bar + IME keyboard insets as CSS variables so edge-to-edge UI never resizes or clips
                ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
                    Insets sysBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
                    Insets topInsets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                    Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                    float density = getResources().getDisplayMetrics().density;
                    if (density <= 0) density = 1f;
                    final int topPx = Math.round(topInsets.top / density);
                    final int bottomPx = Math.round(sysBars.bottom / density);
                    final int imeBottomPx = Math.max(0, Math.round((ime.bottom - sysBars.bottom) / density));
                    v.post(() -> {
                        try {
                            String js = "document.documentElement.style.setProperty('--android-safe-top','" + topPx + "px');" +
                                        "document.documentElement.style.setProperty('--android-safe-bottom','" + bottomPx + "px');" +
                                        "if(window.__museSyncImeInset){window.__museSyncImeInset(" + imeBottomPx + ");}" +
                                        "else{window.__musePendingImeRaw=" + imeBottomPx + ";}";
                            webView.evaluateJavascript(js, null);
                        } catch (Exception ignored) {}
                    });
                    return new WindowInsetsCompat.Builder(windowInsets)
                        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                        .build();
                });
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        registerScreenOffReceiver();
    }

    private void handleBackNavigation() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                webView.evaluateJavascript(
                    "(function(){ try { return (typeof window.__museHandleNativeBack === 'function') ? window.__museHandleNativeBack() : 'exit'; } catch(e) { return 'handled'; } })()",
                    result -> {
                        if (result == null || !result.contains("handled")) {
                            runOnUiThread(() -> moveTaskToBack(true));
                        }
                    }
                );
                return;
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        moveTaskToBack(true);
    }

    @Override
    public void onBackPressed() {
        handleBackNavigation();
    }

    private void registerScreenOffReceiver() {
        try {
            screenOffReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    String act = intent.getAction();
                    if (Intent.ACTION_SCREEN_OFF.equals(act) || Intent.ACTION_SCREEN_ON.equals(act) || Intent.ACTION_USER_PRESENT.equals(act)) {
                        scheduleWebViewKeepAlive(true);
                    }
                }
            };
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_OFF);
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(Intent.ACTION_USER_PRESENT);
            registerReceiver(screenOffReceiver, filter);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public static boolean isJsAudioActive() {
        return jsAudioActive;
    }

    public static boolean shouldKeepWebViewPlaying() {
        MusicForegroundService service = MusicForegroundService.getInstance();
        return jsAudioActive || (service != null && service.isPlayingAudio());
    }

    private boolean isServicePlayingAudio() {
        return shouldKeepWebViewPlaying();
    }

    public void scheduleWebViewKeepAlive(boolean nudgePlayback) {
        keepWebViewAlive();
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.postDelayed(this::keepWebViewAlive, 30);
            webView.postDelayed(this::keepWebViewAlive, 120);
            webView.postDelayed(this::keepWebViewAlive, 320);
            webView.postDelayed(this::keepWebViewAlive, 750);
            webView.postDelayed(this::keepWebViewAlive, 1400);
            if (nudgePlayback && shouldKeepWebViewPlaying()) {
                webView.postDelayed(() -> dispatchMediaAction("ensure-playing"), 140);
                webView.postDelayed(() -> dispatchMediaAction("ensure-playing"), 550);
                webView.postDelayed(() -> dispatchMediaAction("ensure-playing"), 1200);
            }
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus && shouldKeepWebViewPlaying()) {
            scheduleWebViewKeepAlive(true);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        scheduleWebViewKeepAlive(true);
        if (awaitingInstallPermission) {
            awaitingInstallPermission = false;
            boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls();
            try {
                JSONObject ev = new JSONObject();
                ev.put("type", "permission-result");
                ev.put("canInstall", granted);
                dispatchUpdateEvent(ev);
            } catch (Exception ignored) {}
            if (granted && pendingUpdateApkPath != null) {
                File apk = new File(pendingUpdateApkPath);
                if (apk.exists()) {
                    launchApkInstallerIntent(this, apk);
                }
            }
        }
    }

    public static boolean launchApkInstallerIntent(Context ctx, File apkFile) {
        try {
            final Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
            final Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (ctx instanceof MainActivity) {
                ((MainActivity) ctx).runOnUiThread(() -> {
                    try { ctx.startActivity(intent); } catch (Exception e) { e.printStackTrace(); }
                });
            } else {
                ctx.startActivity(intent);
            }
            return true;
        } catch (Exception e) {
            e.printStackTrace();
            return false;
        }
    }

    private void flushPlaybackSessionToStorage() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                    "(function(){ try { if (typeof window.__musePersistPlaybackSession === 'function') window.__musePersistPlaybackSession(); } catch(e) {} })()",
                    null
                );
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onPause() {
        super.onPause();
        flushPlaybackSessionToStorage();
        scheduleWebViewKeepAlive(true);
    }

    @Override
    public void onStop() {
        super.onStop();
        flushPlaybackSessionToStorage();
        scheduleWebViewKeepAlive(true);
    }

    private void keepWebViewAlive() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                webView.onResume();
                webView.resumeTimers();
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public boolean hasStoragePermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return checkSelfPermission(Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED;
        } else {
            return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
        }
    }

    public void requestStoragePermission() {
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                requestPermissions(new String[]{Manifest.permission.READ_MEDIA_AUDIO}, REQUEST_STORAGE_PERMISSION);
            } else {
                requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, REQUEST_STORAGE_PERMISSION);
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_STORAGE_PERMISSION) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            boolean permanentlyDenied = false;
            if (!granted) {
                String perm = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        ? Manifest.permission.READ_MEDIA_AUDIO
                        : Manifest.permission.READ_EXTERNAL_STORAGE;
                permanentlyDenied = !ActivityCompat.shouldShowRequestPermissionRationale(this, perm);
            }
            final String eventJs = "window.dispatchEvent(new CustomEvent('device-permission-result', { detail: { granted: " + granted + ", permanentlyDenied: " + permanentlyDenied + " } }));";
            if (getBridge() != null && getBridge().getWebView() != null) {
                runOnUiThread(() -> {
                    try {
                        getBridge().getWebView().evaluateJavascript(eventJs, null);
                    } catch (Exception e) {
                        e.printStackTrace();
                    }
                });
            }
        }
    }

    @Override
    public void onDestroy() {
        if (screenOffReceiver != null) {
            try {
                unregisterReceiver(screenOffReceiver);
            } catch (Exception e) {}
        }
        instance = null;
        super.onDestroy();
    }

    public static class MusicBridge {
        private final Context context;

        public MusicBridge(Context context) {
            this.context = context;
        }

        @JavascriptInterface
        public boolean hasStoragePermission() {
            if (context instanceof MainActivity) {
                return ((MainActivity) context).hasStoragePermission();
            }
            return false;
        }

        @JavascriptInterface
        public void requestStoragePermission() {
            if (context instanceof MainActivity) {
                ((MainActivity) context).requestStoragePermission();
            }
        }

        @JavascriptInterface
        public void openAppSettings() {
            try {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", context.getPackageName(), null));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public String queryDeviceAudio() {
            JSONArray tracks = new JSONArray();
            Uri uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
            String selection = "(" + MediaStore.Audio.Media.IS_MUSIC + " != 0 OR " + MediaStore.Audio.Media.MIME_TYPE + " LIKE 'audio/%') AND " + MediaStore.Audio.Media.DURATION + " >= 10000";
            String[] projection = {
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.ALBUM_ID,
                MediaStore.Audio.Media.DATA
            };
            String sortOrder = MediaStore.Audio.Media.TITLE + " ASC";
            try (Cursor cursor = context.getContentResolver().query(uri, projection, selection, null, sortOrder)) {
                if (cursor != null) {
                    int idCol = cursor.getColumnIndex(MediaStore.Audio.Media._ID);
                    int titleCol = cursor.getColumnIndex(MediaStore.Audio.Media.TITLE);
                    int artistCol = cursor.getColumnIndex(MediaStore.Audio.Media.ARTIST);
                    int albumCol = cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM);
                    int durCol = cursor.getColumnIndex(MediaStore.Audio.Media.DURATION);
                    int albumIdCol = cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM_ID);
                    int dataCol = cursor.getColumnIndex(MediaStore.Audio.Media.DATA);

                    while (cursor.moveToNext()) {
                        long id = cursor.getLong(idCol);
                        String title = cursor.getString(titleCol);
                        String artist = cursor.getString(artistCol);
                        String album = cursor.getString(albumCol);
                        long durationMs = cursor.getLong(durCol);
                        long albumId = cursor.getLong(albumIdCol);
                        String data = dataCol != -1 ? cursor.getString(dataCol) : "";

                        Uri contentUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
                        Uri artworkUri = ContentUris.withAppendedId(Uri.parse("content://media/external/audio/albumart"), albumId);

                        JSONObject track = new JSONObject();
                        track.put("id", "device-ms-" + id);
                        track.put("mediaStoreId", id);
                        track.put("albumId", albumId);
                        track.put("title", (title != null && !title.trim().isEmpty()) ? title : "Unknown Title");
                        track.put("artist", (artist != null && !artist.equals("<unknown>")) ? artist : "Device Music");
                        track.put("album", (album != null && !album.equals("<unknown>")) ? album : "Phone Storage");
                        track.put("duration", durationMs > 0 ? (int)(durationMs / 1000) : 210);
                        track.put("contentUri", contentUri.toString());
                        track.put("cover", artworkUri.toString());
                        track.put("filePath", data != null ? data : "");
                        track.put("source", "device");
                        track.put("isDeviceTrack", true);

                        tracks.put(track);
                    }
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            return tracks.toString();
        }

        @JavascriptInterface
        public void playDeviceTrackNative(String trackJson, String queueJson, int queueIndex, boolean isShuffle, String repeatMode) {
            try {
                Intent intent = new Intent(context, MusicForegroundService.class);
                intent.setAction(MusicForegroundService.ACTION_PLAY_DEVICE);
                intent.putExtra("trackJson", trackJson);
                intent.putExtra("queueJson", queueJson);
                intent.putExtra("queueIndex", queueIndex);
                intent.putExtra("isShuffle", isShuffle);
                intent.putExtra("repeatMode", repeatMode);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent);
                } else {
                    context.startService(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void pauseDeviceAudio() {
            try {
                MusicForegroundService service = MusicForegroundService.getInstance();
                if (service != null) {
                    service.pauseDeviceAudio();
                } else {
                    Intent intent = new Intent(context, MusicForegroundService.class);
                    intent.setAction(MusicForegroundService.ACTION_PAUSE_DEVICE);
                    context.startService(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void resumeDeviceAudio() {
            try {
                MusicForegroundService service = MusicForegroundService.getInstance();
                if (service != null) {
                    service.resumeDeviceAudio();
                } else {
                    Intent intent = new Intent(context, MusicForegroundService.class);
                    intent.setAction(MusicForegroundService.ACTION_RESUME_DEVICE);
                    context.startService(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void seekDeviceAudio(double seconds) {
            try {
                MusicForegroundService service = MusicForegroundService.getInstance();
                if (service != null) {
                    service.seekDeviceAudio((long)(seconds * 1000));
                } else {
                    Intent intent = new Intent(context, MusicForegroundService.class);
                    intent.setAction(MusicForegroundService.ACTION_SEEK_DEVICE);
                    intent.putExtra("position", (long)(seconds * 1000));
                    context.startService(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public String getNativePlaybackState() {
            try {
                MusicForegroundService service = MusicForegroundService.getInstance();
                if (service != null) {
                    return service.getPlaybackStateJson();
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            return "{}";
        }

        @JavascriptInterface
        public void syncPlaybackSource(String source) {
            try {
                MusicForegroundService service = MusicForegroundService.getInstance();
                if (service != null) {
                    service.setActivePlaybackSource(source);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public String getAlbumArt(long trackId, long albumId) {
            try {
                Bitmap bitmap = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && trackId > 0) {
                    Uri trackUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, trackId);
                    bitmap = context.getContentResolver().loadThumbnail(trackUri, new Size(300, 300), null);
                } else if (albumId > 0) {
                    Uri albumArtUri = ContentUris.withAppendedId(Uri.parse("content://media/external/audio/albumart"), albumId);
                    try (InputStream is = context.getContentResolver().openInputStream(albumArtUri)) {
                        if (is != null) {
                            bitmap = BitmapFactory.decodeStream(is);
                        }
                    } catch (Exception ignored) {}
                }
                if (bitmap != null) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 85, baos);
                    byte[] bytes = baos.toByteArray();
                    return "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
                }
            } catch (Exception ignored) {}
            return "";
        }

        @JavascriptInterface
        public void setPlaybackActive(boolean active) {
            jsAudioActive = active;
            if (active) {
                if (context instanceof MainActivity) {
                    ((MainActivity) context).runOnUiThread(() -> ((MainActivity) context).keepWebViewAlive());
                }
            }
        }

        @JavascriptInterface
        public void setLikedState(boolean isLiked) {
            try {
                MusicForegroundService.setPendingLikedState(isLiked);
                MusicForegroundService service = MusicForegroundService.getInstance();
                if (service != null) {
                    service.setLikedStateDirect(isLiked);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void playTrack(String title, String artist, boolean isPlaying) {
            updateState(title, artist, "MUSE", "", 0, 0, isPlaying);
        }

        @JavascriptInterface
        public void updateState(String title, String artist, String album, String coverUrl, double durationSec, double currentSec, boolean isPlaying) {
            try {
                long durationMs = (long)(durationSec * 1000);
                long currentMs = (long)(currentSec * 1000);
                MusicForegroundService service = MusicForegroundService.getInstance();
                if (service != null) {
                    service.updateStateDirect(title, artist, album, coverUrl, durationMs, currentMs, isPlaying);
                    return;
                }
                // Only spin up a new foreground service when playback actually begins
                if (!isPlaying) {
                    return;
                }
                Intent intent = new Intent(context, MusicForegroundService.class);
                intent.setAction(MusicForegroundService.ACTION_UPDATE);
                intent.putExtra("title", title);
                intent.putExtra("artist", artist);
                intent.putExtra("album", album);
                intent.putExtra("coverUrl", coverUrl);
                intent.putExtra("duration", durationMs);
                intent.putExtra("currentTime", currentMs);
                intent.putExtra("isPlaying", isPlaying);
                intent.putExtra("isLiked", MusicForegroundService.getPendingLikedState());
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent);
                } else {
                    context.startService(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void stopService() {
            try {
                Intent intent = new Intent(context, MusicForegroundService.class);
                context.stopService(intent);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public String fetchInnerTube(String endpoint, String payloadJson) {
            HttpURLConnection conn = null;
            try {
                String cleanEndpoint = endpoint != null ? endpoint.replaceAll("^/+", "") : "search";
                URL url = new URL("https://music.youtube.com/youtubei/v1/" + cleanEndpoint + "?prettyPrint=false");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(7000);
                conn.setReadTimeout(8000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("Origin", "https://music.youtube.com");
                conn.setRequestProperty("Referer", "https://music.youtube.com");
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");

                byte[] bodyBytes = (payloadJson != null ? payloadJson : "{}").getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bodyBytes);
                }

                int status = conn.getResponseCode();
                InputStream is = status >= 200 && status < 400 ? conn.getInputStream() : conn.getErrorStream();
                if (is == null) return "";
                BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                return status >= 200 && status < 400 ? sb.toString() : "";
            } catch (Exception e) {
                e.printStackTrace();
                return "";
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                PackageInfo pInfo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.PackageInfoFlags.of(0))
                    : context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
                return pInfo != null && pInfo.versionName != null ? pInfo.versionName : "1.0.4";
            } catch (Exception e) {
                return "1.0.4";
            }
        }

        @JavascriptInterface
        public long getAppVersionCode() {
            try {
                PackageInfo pInfo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.PackageInfoFlags.of(0))
                    : context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
                if (pInfo == null) return 1L;
                return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pInfo.getLongVersionCode()
                    : pInfo.versionCode;
            } catch (Exception e) {
                return 1L;
            }
        }

        @JavascriptInterface
        public boolean canInstallUnknownApps() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try {
                    return context.getPackageManager().canRequestPackageInstalls();
                } catch (Exception e) {
                    return false;
                }
            }
            return true;
        }

        @JavascriptInterface
        public void openUnknownAppSourcesSettings() {
            try {
                if (context instanceof MainActivity) {
                    ((MainActivity) context).awaitingInstallPermission = true;
                }
                final Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + context.getPackageName()));
                } else {
                    intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (context instanceof MainActivity) {
                    ((MainActivity) context).runOnUiThread(() -> {
                        try { context.startActivity(intent); } catch (Exception ignored) { openAppSettings(); }
                    });
                } else {
                    context.startActivity(intent);
                }
            } catch (Exception e) {
                openAppSettings();
            }
        }

        @JavascriptInterface
        public void openExternalUrl(String targetUrl) {
            try {
                if (targetUrl != null && (targetUrl.startsWith("https://") || targetUrl.startsWith("http://"))) {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public boolean installDownloadedApk() {
            try {
                String path = (context instanceof MainActivity) ? ((MainActivity) context).pendingUpdateApkPath : null;
                if (path == null) {
                    File cached = new File(new File(context.getCacheDir(), "updates"), "MUSE-update.apk");
                    if (cached.exists()) path = cached.getAbsolutePath();
                }
                if (path == null) return false;
                File apkFile = new File(path);
                if (!apkFile.exists()) return false;

                if (!canInstallUnknownApps()) {
                    openUnknownAppSourcesSettings();
                    return false;
                }
                return MainActivity.launchApkInstallerIntent(context, apkFile);
            } catch (Exception e) {
                e.printStackTrace();
                return false;
            }
        }

        private String fetchTextWithRedirects(String targetUrl) throws Exception {
            HttpURLConnection conn = null;
            try {
                String currentUrl = targetUrl;
                for (int hop = 0; hop < 6; hop++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(9000);
                    conn.setReadTimeout(10000);
                    conn.setRequestProperty("User-Agent", "MUSE-Android-Updater/1.0");
                    conn.setRequestProperty("Accept", "application/atom+xml, text/html, application/xml, */*");

                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty()) {
                            throw new IllegalStateException("Redirect missing location");
                        }
                        currentUrl = new URL(url, location).toString();
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new IllegalStateException("HTTP " + code);
                    }
                    try (InputStream is = conn.getInputStream();
                         BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                        StringBuilder sb = new StringBuilder();
                        char[] buf = new char[4096];
                        int n;
                        int total = 0;
                        while ((n = reader.read(buf)) != -1) {
                            sb.append(buf, 0, n);
                            total += n;
                            if (total >= 524288) break;
                        }
                        return sb.toString();
                    }
                }
                throw new IllegalStateException("Too many redirects");
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }
        }

        private int compareSemverParts(String a, String b) {
            String[] ap = a.split("\\.");
            String[] bp = b.split("\\.");
            int max = Math.max(ap.length, bp.length);
            for (int i = 0; i < max; i++) {
                int av = 0;
                int bv = 0;
                try { if (i < ap.length) av = Integer.parseInt(ap[i]); } catch (Exception ignored) {}
                try { if (i < bp.length) bv = Integer.parseInt(bp[i]); } catch (Exception ignored) {}
                if (av != bv) return Integer.compare(av, bv);
            }
            return 0;
        }

        @JavascriptInterface
        public void checkLatestReleaseNative(final String requestId, final String ownerRepo) {
            final String repo = (ownerRepo != null && ownerRepo.contains("/")) ? ownerRepo.trim() : "purimsq/MeloMusic";
            new Thread(() -> {
                try {
                    String atomUrl = "https://github.com/" + repo + "/releases.atom";
                    String atomXml = fetchTextWithRedirects(atomUrl);

                    // Match Android release tags like /releases/tag/android-v1.0.5 (skip desktop v1.0.4 tags)
                    Pattern tagPattern = Pattern.compile("/releases/tag/((?:android-|mobile-)v(\\d+\\.\\d+\\.\\d+))\"");
                    Matcher tagMatcher = tagPattern.matcher(atomXml);

                    String bestTag = "";
                    String bestVer = "";
                    while (tagMatcher.find()) {
                        String fullTag = tagMatcher.group(1);
                        String semver = tagMatcher.group(2);
                        if (fullTag != null && semver != null) {
                            String lower = fullTag.toLowerCase();
                            if (lower.contains("beta") || lower.contains("alpha") || lower.contains("rc")) continue;
                            if (bestVer.isEmpty() || compareSemverParts(semver, bestVer) > 0) {
                                bestTag = fullTag;
                                bestVer = semver;
                            }
                        }
                    }

                    JSONObject ev = new JSONObject();
                    ev.put("type", "release-check");
                    ev.put("requestId", requestId != null ? requestId : "");
                    ev.put("ok", true);

                    if (!bestTag.isEmpty() && !bestVer.isEmpty()) {
                        String htmlUrl = "https://github.com/" + repo + "/releases/tag/" + bestTag;
                        String assetsUrl = "https://github.com/" + repo + "/releases/expanded_assets/" + bestTag;
                        String assetsHtml = fetchTextWithRedirects(assetsUrl);

                        Pattern apkPattern = Pattern.compile("href=\"([^\"]*?/releases/download/" + Pattern.quote(bestTag) + "/[^\"<>]+\\.apk)\"");
                        Matcher apkMatcher = apkPattern.matcher(assetsHtml);
                        String fallbackApk = "";
                        String preferredApk = "";
                        while (apkMatcher.find()) {
                            String relPath = apkMatcher.group(1);
                            if (relPath == null) continue;
                            String fullUrl = relPath.startsWith("http") ? relPath : ("https://github.com" + relPath);
                            if (fallbackApk.isEmpty()) fallbackApk = fullUrl;
                            if (fullUrl.toLowerCase().matches(".*muse.*android.*\\.apk$")) {
                                preferredApk = fullUrl;
                                if (fullUrl.toLowerCase().contains("-v" + bestVer.toLowerCase())) {
                                    break;
                                }
                            }
                        }

                        String downloadUrl = !preferredApk.isEmpty() ? preferredApk : fallbackApk;
                        ev.put("tagName", bestTag);
                        ev.put("version", bestVer);
                        ev.put("htmlUrl", htmlUrl);
                        ev.put("downloadUrl", !downloadUrl.isEmpty() ? downloadUrl : htmlUrl);
                        ev.put("isDirectApk", !downloadUrl.isEmpty());
                    } else {
                        ev.put("tagName", "");
                        ev.put("version", "");
                        ev.put("isDirectApk", false);
                    }

                    MainActivity.dispatchUpdateEvent(ev);
                } catch (Exception e) {
                    try {
                        JSONObject ev = new JSONObject();
                        ev.put("type", "release-check");
                        ev.put("requestId", requestId != null ? requestId : "");
                        ev.put("ok", false);
                        ev.put("error", e.getMessage() != null ? e.getMessage() : "Release check failed");
                        MainActivity.dispatchUpdateEvent(ev);
                    } catch (Exception ignored) {}
                }
            }).start();
        }

        @JavascriptInterface
        public void downloadAndInstallApk(final String apkUrl) {
            if (apkUrl == null || !apkUrl.startsWith("https://")) {
                try {
                    JSONObject err = new JSONObject();
                    err.put("type", "error");
                    err.put("message", "Invalid update download URL");
                    MainActivity.dispatchUpdateEvent(err);
                } catch (Exception ignored) {}
                return;
            }

            MainActivity act = (context instanceof MainActivity) ? (MainActivity) context : MainActivity.getInstance();
            if (act == null) return;
            if (!act.isDownloadingUpdate.compareAndSet(false, true)) return;

            new Thread(() -> {
                HttpURLConnection conn = null;
                File partFile = null;
                try {
                    File updatesDir = new File(context.getCacheDir(), "updates");
                    if (!updatesDir.exists()) updatesDir.mkdirs();

                    File[] stale = updatesDir.listFiles();
                    if (stale != null) {
                        for (File f : stale) {
                            try { f.delete(); } catch (Exception ignored) {}
                        }
                    }

                    partFile = new File(updatesDir, "MUSE-update.apk.part");
                    File finalFile = new File(updatesDir, "MUSE-update.apk");

                    String currentUrl = apkUrl;
                    for (int hop = 0; hop < 8; hop++) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("User-Agent", "MUSE-Android-Updater/1.0");
                        conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");

                        int code = conn.getResponseCode();
                        if (code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308) {
                            String location = conn.getHeaderField("Location");
                            conn.disconnect();
                            conn = null;
                            if (location == null || location.isEmpty()) {
                                throw new IllegalStateException("Redirect location missing");
                            }
                            URL nextUrl = new URL(url, location);
                            currentUrl = nextUrl.toString();
                            continue;
                        }
                        if (code < 200 || code >= 300) {
                            throw new IllegalStateException("HTTP error " + code);
                        }
                        break;
                    }

                    if (conn == null) {
                        throw new IllegalStateException("Too many redirects");
                    }

                    long totalBytes = -1L;
                    try {
                        String clHeader = conn.getHeaderField("Content-Length");
                        if (clHeader != null && !clHeader.trim().isEmpty()) {
                            totalBytes = Long.parseLong(clHeader.trim());
                        }
                    } catch (Exception ignored) {}
                    long receivedBytes = 0;
                    long lastEmitMs = 0;

                    try (InputStream is = conn.getInputStream();
                         FileOutputStream fos = new FileOutputStream(partFile)) {
                        byte[] buf = new byte[16384];
                        int read;
                        while ((read = is.read(buf)) != -1) {
                            fos.write(buf, 0, read);
                            receivedBytes += read;

                            long now = System.currentTimeMillis();
                            if (now - lastEmitMs >= 140) {
                                lastEmitMs = now;
                                double pct = totalBytes > 0
                                    ? Math.min(99.9, (receivedBytes * 100.0) / totalBytes)
                                    : Math.min(95.0, (receivedBytes / (25.0 * 1024 * 1024)) * 90.0);
                                JSONObject prog = new JSONObject();
                                prog.put("type", "progress");
                                prog.put("percent", pct);
                                prog.put("receivedBytes", receivedBytes);
                                prog.put("totalBytes", totalBytes);
                                MainActivity.dispatchUpdateEvent(prog);
                            }
                        }
                        fos.flush();
                    }

                    JSONObject verEv = new JSONObject();
                    verEv.put("type", "verifying");
                    MainActivity.dispatchUpdateEvent(verEv);

                    if (!partFile.exists() || partFile.length() < 512 * 1024) {
                        throw new IllegalStateException("Downloaded APK appears incomplete");
                    }

                    // Check ZIP/APK magic header ('PK') before renaming
                    try (FileInputStream checkIs = new FileInputStream(partFile)) {
                        byte[] hdr = new byte[2];
                        if (checkIs.read(hdr) != 2 || hdr[0] != 0x50 || hdr[1] != 0x4B) {
                            throw new IllegalStateException("Downloaded file is not a valid APK archive");
                        }
                    }

                    PackageInfo archiveInfo = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        ? context.getPackageManager().getPackageArchiveInfo(partFile.getAbsolutePath(), PackageManager.PackageInfoFlags.of(0))
                        : context.getPackageManager().getPackageArchiveInfo(partFile.getAbsolutePath(), 0);
                    if (archiveInfo != null && !context.getPackageName().equals(archiveInfo.packageName)) {
                        throw new IllegalStateException("APK package mismatch");
                    }

                    if (finalFile.exists()) {
                        finalFile.delete();
                    }
                    if (!partFile.renameTo(finalFile)) {
                        throw new IllegalStateException("Failed to finalize update package");
                    }

                    act.pendingUpdateApkPath = finalFile.getAbsolutePath();
                    JSONObject readyEv = new JSONObject();
                    readyEv.put("type", "ready");
                    MainActivity.dispatchUpdateEvent(readyEv);

                    if (!canInstallUnknownApps()) {
                        JSONObject permEv = new JSONObject();
                        permEv.put("type", "permission-required");
                        MainActivity.dispatchUpdateEvent(permEv);
                        openUnknownAppSourcesSettings();
                    } else {
                        boolean launched = MainActivity.launchApkInstallerIntent(context, finalFile);
                        if (!launched) {
                            throw new IllegalStateException("Could not open Android package installer");
                        }
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                    if (partFile != null && partFile.exists()) {
                        try { partFile.delete(); } catch (Exception ignored) {}
                    }
                    try {
                        JSONObject err = new JSONObject();
                        err.put("type", "error");
                        err.put("message", e.getMessage() != null ? e.getMessage() : "Download failed");
                        MainActivity.dispatchUpdateEvent(err);
                    } catch (Exception ignored) {}
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                    act.isDownloadingUpdate.set(false);
                }
            }).start();
        }
    }
}
