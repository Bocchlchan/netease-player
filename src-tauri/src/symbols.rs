use std::collections::HashMap;

#[tauri::command]
pub async fn desktop_symbols(
    app: tauri::AppHandle,
    names: Vec<String>,
) -> Result<HashMap<String, String>, String> {
    #[cfg(target_os = "macos")]
    {
        let (send, receive) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let images = objc2::rc::autoreleasepool(|_| {
                names
                    .into_iter()
                    .filter_map(|name| symbol_png(&name).map(|png| (name, png)))
                    .collect()
            });
            let _ = send.send(images);
        })
        .map_err(|error| error.to_string())?;
        receive.await.map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, names);
        Ok(HashMap::new())
    }
}

#[cfg(target_os = "macos")]
fn symbol_png(name: &str) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use objc2::AnyThread;
    use objc2_app_kit::{
        NSBitmapImageFileType, NSBitmapImageRep, NSDeviceRGBColorSpace, NSFontWeightMedium,
        NSGraphicsContext, NSImage, NSImageSymbolConfiguration,
    };
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

    let image = NSImage::imageWithSystemSymbolName_accessibilityDescription(
        &NSString::from_str(name),
        None,
    )?;
    let configuration =
        NSImageSymbolConfiguration::configurationWithPointSize_weight(68.0, unsafe {
            NSFontWeightMedium
        });
    let image = image.imageWithSymbolConfiguration(&configuration)?;
    let bitmap = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(), std::ptr::null_mut(), 96, 96, 8, 4, true, false,
            NSDeviceRGBColorSpace, 96 * 4, 32,
        )
    }?;
    unsafe { bitmap.bitmapData().write_bytes(0, 96 * 96 * 4) };
    let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bitmap)?;
    let size = image.size();
    let scale = (84.0 / size.width.max(size.height)).min(1.0);
    let size = NSSize::new(size.width * scale, size.height * scale);
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&context));
    image.drawInRect(NSRect::new(
        NSPoint::new((96.0 - size.width) / 2.0, (96.0 - size.height) / 2.0),
        size,
    ));
    NSGraphicsContext::restoreGraphicsState_class();

    let png = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
    }?;
    Some(STANDARD.encode(png.to_vec()))
}
