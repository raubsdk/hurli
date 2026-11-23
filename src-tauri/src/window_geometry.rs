//! macOS geometry uses logical points to avoid window-state's startup DPI race.

use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{LogicalPosition, LogicalSize, Manager, WindowEvent};

#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct Geometry {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Geometry {
    pub fn valid(&self) -> bool {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|v| v.is_finite())
            && self.width >= 560.0
            && self.height >= 480.0
    }
}

/// Restore in points, and save the latest normal geometry before window destruction.
pub fn install(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let path = app
        .path()
        .app_config_dir()?
        .join("window-geometry-points.json");
    let saved = std::fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Geometry>(&bytes).ok())
        .filter(Geometry::valid);
    if let Some(saved) = saved {
        let available = window.available_monitors()?.iter().any(|monitor| {
            let scale = monitor.scale_factor();
            let origin = monitor.position().to_logical::<f64>(scale);
            let size = monitor.size().to_logical::<f64>(scale);
            saved.x < origin.x + size.width
                && saved.x + saved.width > origin.x
                && saved.y < origin.y + size.height
                && saved.y + saved.height > origin.y
        });
        if available {
            window.set_position(LogicalPosition::new(saved.x, saved.y))?;
            window.set_size(LogicalSize::new(saved.width, saved.height))?;
        }
    }
    let geometry = Arc::new(Mutex::new(saved));
    let tracked = window.clone();
    window.on_window_event(move |event| {
        if !matches!(
            event,
            WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::CloseRequested { .. }
        ) {
            return;
        }
        let Ok(mut geometry) = geometry.lock() else {
            return;
        };
        if !tracked.is_maximized().unwrap_or(true)
            && !tracked.is_minimized().unwrap_or(true)
            && !tracked.is_fullscreen().unwrap_or(true)
        {
            if let (Ok(scale), Ok(position), Ok(size), Ok(Some(monitor))) = (
                tracked.scale_factor(),
                tracked.outer_position(),
                tracked.inner_size(),
                tracked.current_monitor(),
            ) {
                // Startup and cross-monitor events may arrive before the backing scale settles.
                if (scale - monitor.scale_factor()).abs() < f64::EPSILON {
                    let position = position.to_logical::<f64>(scale);
                    let size = size.to_logical::<f64>(scale);
                    let current = Geometry {
                        x: position.x,
                        y: position.y,
                        width: size.width,
                        height: size.height,
                    };
                    if current.valid() {
                        *geometry = Some(current);
                    }
                }
            }
        }
        if matches!(event, WindowEvent::CloseRequested { .. }) {
            if let Some(current) = *geometry {
                let save = || -> Result<(), Box<dyn std::error::Error>> {
                    use std::io::Write;
                    let parent = path.parent().ok_or("Missing config directory")?;
                    std::fs::create_dir_all(parent)?;
                    let mut file = tempfile::NamedTempFile::new_in(parent)?;
                    file.write_all(&serde_json::to_vec(&current)?)?;
                    file.as_file().sync_all()?;
                    file.persist(&path)?;
                    Ok(())
                };
                if let Err(error) = save() {
                    eprintln!("hurli::window_geometry: Could not save window geometry: {error}");
                }
            }
        }
    });
    Ok(())
}
