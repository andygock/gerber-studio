use std::{
    collections::BTreeSet,
    sync::{Arc, Mutex, OnceLock},
};
use usvg::{FontFamily, FontResolver, FontStretch, Options, fontdb};
use wasm_bindgen::prelude::*;

const FAMILY: &str = "DejaVu Sans";
static FONTS: OnceLock<Arc<fontdb::Database>> = OnceLock::new();

#[wasm_bindgen]
pub fn svg_fonts_loaded() -> bool {
    FONTS.get().is_some()
}

#[wasm_bindgen]
pub fn set_svg_fonts(
    regular: Vec<u8>,
    bold: Vec<u8>,
    oblique: Vec<u8>,
    bold_oblique: Vec<u8>,
) -> Result<(), String> {
    if svg_fonts_loaded() {
        return Ok(());
    }
    let mut database = fontdb::Database::new();
    for face in [regular, bold, oblique, bold_oblique] {
        database.load_font_data(face);
    }
    if database.faces().count() != 4 {
        return Err("Unable to load the four bundled SVG font faces.".into());
    }
    database.set_sans_serif_family(FAMILY);
    database.set_serif_family(FAMILY);
    let _ = FONTS.set(Arc::new(database));
    Ok(())
}

#[derive(Default)]
pub struct FontDiagnostics {
    warnings: Mutex<BTreeSet<String>>,
    missing: Mutex<BTreeSet<char>>,
}

impl FontDiagnostics {
    pub fn options<'a>(&'a self, options: &mut Options<'a>) -> Result<(), String> {
        options.fontdb = FONTS
            .get()
            .cloned()
            .ok_or("SVG text requires the bundled font assets.")?;
        options.font_family = FAMILY.into();
        let select = FontResolver::default_font_selector();
        let fallback = FontResolver::default_fallback_selector();
        options.font_resolver = FontResolver {
            select_font: Box::new(move |font, database| {
                let selected = select(font, database)?;
                let face = database.face(selected)?;
                let family_matches = match font.families().first() {
                    Some(FontFamily::SansSerif) => true,
                    Some(FontFamily::Named(name)) => name.eq_ignore_ascii_case(FAMILY),
                    _ => false,
                };
                if !family_matches
                    || font.weight() != face.weight.0
                    || font.stretch() != FontStretch::Normal
                {
                    let requested = font
                        .families()
                        .iter()
                        .map(ToString::to_string)
                        .collect::<Vec<_>>()
                        .join(", ");
                    self.warnings.lock().unwrap().insert(format!(
                        "SVG text requested {requested} (weight {}) and uses the bundled {} face (weight {}). Review the outlines before fabrication.",
                        font.weight(), face.post_script_name, face.weight.0
                    ));
                }
                Some(selected)
            }),
            select_fallback: Box::new(move |character, used, database| {
                let selected = fallback(character, used, database);
                if selected.is_none() {
                    self.missing.lock().unwrap().insert(character);
                } else if let Some(face) = selected.and_then(|id| database.face(id)) {
                    self.warnings.lock().unwrap().insert(format!(
                        "SVG text uses the bundled {} face for glyph U+{:04X}. Review the outlines before fabrication.",
                        face.post_script_name, character as u32,
                    ));
                }
                selected
            }),
        };
        Ok(())
    }

    pub fn finish(self) -> Result<BTreeSet<String>, String> {
        let missing = self.missing.into_inner().unwrap();
        if let Some(character) = missing.first() {
            return Err(format!(
                "No bundled SVG font has a glyph for U+{:04X}. Convert that text to paths using its original font.",
                *character as u32
            ));
        }
        Ok(self.warnings.into_inner().unwrap())
    }
}
