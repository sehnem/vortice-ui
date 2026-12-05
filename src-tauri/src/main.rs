// SPDX-License-Identifier: LicenseRef-Proprietary
// No console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    vortice_ui_lib::run()
}
