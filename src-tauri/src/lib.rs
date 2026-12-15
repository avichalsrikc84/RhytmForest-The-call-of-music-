pub fn run() {
    // Ask WebView2 for the discrete GPU and lift Chromium's frame/GPU limits.
    // Must be set before the webview is created.
    #[cfg(target_os = "windows")]
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "--force_high_performance_gpu --ignore-gpu-blocklist --enable-gpu-rasterization",
    );

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running RhythmForest");
}
