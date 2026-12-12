// SPDX-License-Identifier: AGPL-3.0-or-later
//! The desktop shell: one window, one engine sidecar, the command that carries the
//! webview's calls to it, and the `engine` event that carries the engine's
//! notifications (job progress and results) back.

mod engine;

use engine::Engine;
use serde_json::Value;
use std::sync::Arc;
use tauri::{Emitter, Manager, State};

/// A call from the webview: an engine method and its params. The error is a string
/// the webview shows (the engine's JSON-RPC error, or why the engine is unavailable).
#[tauri::command]
async fn engine_call(
    engine: State<'_, Engine>,
    method: String,
    params: Value,
) -> Result<Value, Value> {
    let engine = engine.inner().clone();
    tauri::async_runtime::spawn_blocking(move || engine.call(&method, params))
        .await
        .map_err(|e| Value::String(format!("the engine call did not complete: {e}")))?
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let notify: engine::Notify = Arc::new(move |msg| {
                let _ = handle.emit("engine", msg);
            });
            let resources = app.path().resource_dir().ok();
            app.manage(Engine::start(engine::command(resources.as_deref()), notify));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine_call])
        .build(tauri::generate_context!())
        .expect("the application could not start")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<Engine>().stop();
            }
        });
}
