use roxmltree::{Document, Node, ParsingOptions};
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    fmt::Write,
};
use usvg::tiny_skia_path::{Path, PathSegment, PathStroker, Size, Transform};
use wasm_bindgen::prelude::*;

mod fonts;

const SVG: &str = "http://www.w3.org/2000/svg";
const XML: &str = "http://www.w3.org/XML/1998/namespace";
const XLINK: &str = "http://www.w3.org/1999/xlink";
const MAX_NODES: usize = 10_000;
const MAX_DEPTH: usize = 64;
// Match the standalone geometry engine's vertex ceiling before serialising paths.
const MAX_SEGMENTS: usize = 200_000;

// Interaction and rendering hints have no counterpart in physical material geometry.
const NON_GEOMETRIC_PRESENTATION: &[&str] = &[
    "-inkscape-font-specification",
    "buffered-rendering",
    "color-rendering",
    "cursor",
    "enable-background",
    "image-rendering",
    // SVG text in this adapter uses explicit baselines. Flowed text is rejected separately.
    "line-height",
    "pointer-events",
    "text-rendering",
    "touch-action",
    "user-select",
];

const PRESENTATION: &[&str] = &[
    "fill",
    "fill-rule",
    "fill-opacity",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-dasharray",
    "stroke-dashoffset",
    "opacity",
    "display",
    "visibility",
    "clip-path",
    "clip-rule",
    "overflow",
    "color",
    "font-size",
    "font-family",
    "font-kerning",
    "font-style",
    "font-weight",
    "font-variant",
    "font-stretch",
    "letter-spacing",
    "word-spacing",
    "text-anchor",
    "text-decoration",
    "direction",
    "dominant-baseline",
    "alignment-baseline",
    "baseline-shift",
    "writing-mode",
    "color-interpolation",
    "shape-rendering",
    "paint-order",
    "marker-start",
    "marker-mid",
    "marker-end",
];

fn unsupported(feature: &str) -> String {
    format!("Unsupported SVG {feature} for physical artwork.")
}

fn reference(value: &str) -> Option<&str> {
    value
        .strip_prefix("url(")?
        .strip_suffix(')')?
        .trim()
        .trim_matches(['\'', '"'])
        .strip_prefix('#')
        .filter(|id| !id.is_empty())
}

fn validate_paint(name: &str, value: &str) -> Result<(), String> {
    if value.contains("var(") || value.contains("calc(") || value.contains('\\') {
        return Err(unsupported(&format!("value {value} on {name}")));
    }
    if value.contains("url(")
        && (!matches!(
            name,
            "clip-path" | "marker-start" | "marker-mid" | "marker-end"
        ) || reference(value).is_none())
    {
        return Err(unsupported(&format!(
            "paint server or external reference on {name}"
        )));
    }
    if matches!(name, "fill" | "stroke" | "color")
        && !matches!(value, "none" | "currentColor" | "inherit" | "transparent")
        && value.parse::<svgtypes::Color>().is_err()
    {
        return Err(unsupported(&format!("paint {value}")));
    }
    if matches!(name, "fill-rule" | "clip-rule")
        && !matches!(value, "evenodd" | "nonzero" | "inherit")
    {
        return Err(unsupported(&format!("{name} {value}")));
    }
    let valid = match name {
        "font-size" => {
            matches!(
                value,
                "inherit"
                    | "xx-small"
                    | "x-small"
                    | "small"
                    | "medium"
                    | "large"
                    | "x-large"
                    | "xx-large"
                    | "smaller"
                    | "larger"
            ) || value
                .parse::<svgtypes::Length>()
                .is_ok_and(|size| size.number >= 0.0)
        }
        "stroke-width" => {
            value == "inherit"
                || value
                    .parse::<svgtypes::Length>()
                    .is_ok_and(|v| v.number >= 0.0)
        }
        "stroke-dashoffset" => value == "inherit" || value.parse::<svgtypes::Length>().is_ok(),
        "stroke-dasharray" => {
            matches!(value, "none" | "inherit")
                || (!value.is_empty()
                    && svgtypes::LengthListParser::from(value)
                        .all(|v| v.is_ok_and(|v| v.number >= 0.0)))
        }
        "stroke-linecap" => matches!(value, "butt" | "round" | "square" | "inherit"),
        "stroke-linejoin" => matches!(
            value,
            "miter" | "miter-clip" | "round" | "bevel" | "inherit"
        ),
        "stroke-miterlimit" => {
            value == "inherit"
                || value
                    .parse::<f64>()
                    .is_ok_and(|v| v.is_finite() && v >= 1.0)
        }
        "opacity" | "stroke-opacity" | "fill-opacity" => {
            value == "inherit"
                || value
                    .strip_suffix('%')
                    .unwrap_or(value)
                    .parse::<f64>()
                    .is_ok_and(f64::is_finite)
        }
        "visibility" => matches!(value, "visible" | "hidden" | "collapse" | "inherit"),
        _ => true,
    };
    if !valid {
        return Err(unsupported(&format!("value {value} on {name}")));
    }
    if matches!(
        name,
        "clip-path" | "marker-start" | "marker-mid" | "marker-end"
    ) && !matches!(value, "none" | "inherit")
        && reference(value).is_none()
    {
        return Err(unsupported(&format!("{name} {value}")));
    }
    Ok(())
}

fn validate_css<'a>(
    css: &'a str,
    sheet: bool,
    references: &mut Vec<(&'a str, &'a str)>,
) -> Result<(), String> {
    let validate = |body: &'a str, references: &mut Vec<(&'a str, &'a str)>| {
        for item in body
            .split(';')
            .map(str::trim)
            .filter(|item| !item.is_empty())
        {
            let (name, value) = item.split_once(':').ok_or("Invalid SVG CSS declaration.")?;
            let name = name.trim();
            let value = value
                .trim()
                .strip_suffix("!important")
                .unwrap_or(value.trim())
                .trim();
            if NON_GEOMETRIC_PRESENTATION.contains(&name) {
                continue;
            }
            if name == "font" {
                if svgtypes::FontShorthand::from_str(value).is_err() {
                    return Err(unsupported(&format!("CSS font shorthand {value}")));
                }
            } else if !PRESENTATION.contains(&name) {
                return Err(unsupported(&format!("CSS property {name}")));
            }
            validate_paint(name, value)?;
            if let Some(id) = reference(value) {
                references.push((name, id));
            }
        }
        Ok(())
    };
    if !sheet {
        return validate(css, references);
    }
    if css.contains('@') || css.contains('\\') {
        return Err(unsupported("CSS at-rules or escapes"));
    }
    let mut remaining = css;
    while !remaining.trim().is_empty() {
        if let Some(comment) = remaining.trim_start().strip_prefix("/*") {
            remaining = comment
                .split_once("*/")
                .ok_or("Invalid SVG CSS comment.")?
                .1;
            continue;
        }
        let (selectors, rest) = remaining.split_once('{').ok_or("Invalid SVG stylesheet.")?;
        let (body, rest) = rest.split_once('}').ok_or("Invalid SVG stylesheet.")?;
        if selectors
            .split(',')
            .any(|selector| simplecss::Selector::parse(selector.trim()).is_none())
        {
            return Err(unsupported("CSS selector"));
        }
        validate(body, references)?;
        remaining = rest;
    }
    Ok(())
}

fn local_attributes(tag: &str) -> &'static [&'static str] {
    match tag {
        "svg" | "symbol" => &[
            "x",
            "y",
            "width",
            "height",
            "viewBox",
            "preserveAspectRatio",
            "version",
            "baseProfile",
        ],
        "use" => &["x", "y", "width", "height", "href"],
        "path" => &["d"],
        "rect" => &["x", "y", "width", "height", "rx", "ry"],
        "circle" => &["cx", "cy", "r"],
        "ellipse" => &["cx", "cy", "rx", "ry"],
        "line" => &["x1", "y1", "x2", "y2"],
        "polygon" | "polyline" => &["points"],
        "clipPath" => &["clipPathUnits"],
        "marker" => &[
            "markerWidth",
            "markerHeight",
            "refX",
            "refY",
            "markerUnits",
            "orient",
            "viewBox",
            "preserveAspectRatio",
        ],
        "style" => &["type"],
        "text" | "tspan" => &["x", "y", "dx", "dy", "rotate", "textLength", "lengthAdjust"],
        "textPath" => &["href", "startOffset", "textLength", "lengthAdjust"],
        _ => &[],
    }
}

fn validate_geometry_attribute(tag: &str, name: &str, value: &str) -> Result<(), String> {
    let valid = match name {
        "x" | "y" | "dx" | "dy" if matches!(tag, "text" | "tspan") => {
            !value.is_empty() && svgtypes::LengthListParser::from(value).all(|part| part.is_ok())
        }
        "rotate" if matches!(tag, "text" | "tspan") => {
            !value.is_empty() && svgtypes::NumberListParser::from(value).all(|part| part.is_ok())
        }
        "startOffset" | "textLength" => value.parse::<svgtypes::Length>().is_ok(),
        "lengthAdjust" => matches!(value, "spacing" | "spacingAndGlyphs"),
        "d" => !svgtypes::PathParser::from(value).any(|part| part.is_err()),
        "transform" => !svgtypes::TransformListParser::from(value).any(|part| part.is_err()),
        "viewBox" => value.parse::<svgtypes::ViewBox>().is_ok(),
        "preserveAspectRatio" => value.parse::<svgtypes::AspectRatio>().is_ok(),
        "x" | "y" | "x1" | "y1" | "x2" | "y2" | "cx" | "cy" | "refX" | "refY" => {
            value.parse::<svgtypes::Length>().is_ok()
        }
        "width" | "height" | "r" | "rx" | "ry" | "markerWidth" | "markerHeight" => value
            .parse::<svgtypes::Length>()
            .is_ok_and(|v| v.number >= 0.0),
        _ => true,
    };
    if !valid {
        return Err(if name == "d" {
            "Invalid SVG path data.".into()
        } else {
            format!("Invalid SVG {name} value: {value}.")
        });
    }
    Ok(())
}

fn inspect(doc: &Document<'_>, export: bool) -> Result<(), String> {
    let root = doc.root_element();
    if root.tag_name().name() != "svg" || root.tag_name().namespace() != Some(SVG) {
        return Err("A namespaced SVG root is required.".into());
    }
    let mut ids = HashMap::new();
    let mut uses = HashMap::new();
    let mut references = Vec::new();
    let mut text_characters = 0;
    for (index, node) in root.descendants().filter(Node::is_element).enumerate() {
        if index >= MAX_NODES || node.ancestors().take(MAX_DEPTH + 3).count() > MAX_DEPTH + 2 {
            return Err("SVG exceeds structural limits.".into());
        }
        if node.ancestors().any(|parent| {
            matches!(
                parent.tag_name().name(),
                "metadata" | "title" | "desc" | "namedview"
            )
        }) {
            continue;
        }
        let name = node.tag_name().name();
        if node.tag_name().namespace() != Some(SVG) {
            return Err(unsupported("geometry namespace"));
        }
        if !matches!(
            name,
            "svg"
                | "g"
                | "defs"
                | "symbol"
                | "use"
                | "style"
                | "path"
                | "rect"
                | "circle"
                | "ellipse"
                | "line"
                | "polygon"
                | "polyline"
                | "clipPath"
                | "marker"
                | "text"
                | "tspan"
                | "textPath"
        ) {
            return Err(unsupported(&format!("element <{name}>")));
        }
        if let Some(id) = node.attribute("id") {
            if ids.insert(id, node).is_some() {
                return Err(format!("Duplicate SVG ID {id}."));
            }
        }
        if name == "style" {
            for child in node.children().filter(Node::is_text) {
                validate_css(child.text().unwrap_or_default(), true, &mut references)?;
            }
        }
        if matches!(name, "text" | "tspan" | "textPath") {
            if name != "text"
                && !node
                    .ancestors()
                    .skip(1)
                    .any(|a| a.has_tag_name((SVG, "text")))
            {
                return Err(format!("SVG <{name}> requires a <text> ancestor."));
            }
            text_characters += node
                .children()
                .filter_map(|child| child.is_text().then(|| child.text().unwrap_or_default()))
                .map(|text| text.chars().count())
                .sum::<usize>();
            if text_characters > 4096 {
                return Err("SVG exceeds the 4096-character text limit.".into());
            }
        }
        for attr in node.attributes() {
            let key = attr.name();
            let value = attr.value().trim();
            match attr.namespace() {
                None => (),
                Some(XML) if matches!(key, "space" | "lang") => continue,
                Some(XML) if key == "base" && value.is_empty() => continue,
                Some(XLINK) if key == "href" => (),
                Some(XLINK)
                    if matches!(
                        key,
                        "title" | "role" | "arcrole" | "type" | "show" | "actuate"
                    ) =>
                {
                    continue;
                }
                Some(XML) if key == "base" => {
                    return Err(unsupported("xml:base reference override"));
                }
                Some(XML | SVG | XLINK) => {
                    return Err(unsupported(&format!("attribute namespace on {key}")));
                }
                // usvg disregards other attribute namespaces, even if their local name is a paint property.
                Some(_) => continue,
            }
            if key == "href" && matches!(name, "use" | "textPath") {
                let id = value
                    .strip_prefix('#')
                    .filter(|id| !id.is_empty())
                    .ok_or_else(|| unsupported("external or empty reference"))?;
                if uses.insert(node.id(), id).is_some() {
                    return Err("Ambiguous SVG href.".into());
                }
                references.push((name, id));
            } else if key == "style" {
                validate_css(value, false, &mut references)?;
            } else if PRESENTATION.contains(&key) {
                validate_paint(key, value)?;
                if let Some(id) = reference(value) {
                    references.push((key, id));
                }
            } else if !(matches!(
                key,
                "id" | "class" | "transform" | "lang" | "role" | "focusable" | "tabindex"
            ) || key.starts_with("data-")
                || key.starts_with("aria-")
                || NON_GEOMETRIC_PRESENTATION.contains(&key)
                || local_attributes(name).contains(&key))
            {
                return Err(unsupported(&format!("attribute {key} on <{name}>")));
            }
            validate_geometry_attribute(name, key, value)?;
        }
        if matches!(name, "use" | "textPath") && !uses.contains_key(&node.id()) {
            return Err(format!("SVG <{name}> requires a local reference."));
        }
    }
    for (kind, id) in references {
        let target = ids
            .get(id)
            .ok_or_else(|| format!("SVG reference #{id} was not found."))?;
        let tag = target.tag_name().name();
        let compatible = match kind {
            "clip-path" => tag == "clipPath",
            "textPath" => tag == "path",
            "use" => matches!(
                tag,
                "g" | "svg"
                    | "symbol"
                    | "path"
                    | "rect"
                    | "circle"
                    | "ellipse"
                    | "line"
                    | "polygon"
                    | "polyline"
                    | "use"
                    | "text"
            ),
            _ => tag == "marker",
        };
        if !compatible {
            return Err(format!(
                "SVG {kind} reference #{id} points to incompatible <{tag}> geometry."
            ));
        }
    }
    // Bound expansion before usvg clones referenced content. Nested definition nodes count towards the budget.
    fn expanded(
        node: Node,
        ids: &HashMap<&str, Node>,
        uses: &HashMap<roxmltree::NodeId, &str>,
        stack: &mut HashSet<roxmltree::NodeId>,
        count: &mut usize,
        depth: usize,
    ) -> Result<(), String> {
        *count += 1;
        if *count > MAX_NODES || depth > MAX_DEPTH {
            return Err("SVG exceeds reference expansion limits.".into());
        }
        if !stack.insert(node.id()) {
            return Err("Circular SVG reference.".into());
        }
        if let Some(id) = uses.get(&node.id()) {
            expanded(ids[id], ids, uses, stack, count, depth + 1)?;
        }
        for child in node.children().filter(Node::is_element) {
            expanded(child, ids, uses, stack, count, depth + 1)?;
        }
        stack.remove(&node.id());
        Ok(())
    }
    if !export {
        expanded(root, &ids, &uses, &mut HashSet::new(), &mut 0, 0)?;
    }
    Ok(())
}

fn tree(source: &str, export: bool) -> Result<(usvg::Tree, BTreeSet<String>, bool), String> {
    // A board SVG carries exact geometry alongside the visible paths.
    let limit = if export { 60_000_000 } else { 1_000_000 };
    if source.len() > limit {
        return Err(format!("SVG exceeds the {limit}-byte limit."));
    }
    let doc = Document::parse_with_options(
        source,
        ParsingOptions {
            nodes_limit: 50_000,
            ..Default::default()
        },
    )
    .map_err(|error| format!("Invalid SVG XML: {error}"))?;
    if doc
        .root()
        .children()
        .any(|node| node.is_pi() && node.pi().is_some_and(|pi| pi.target == "xml-stylesheet"))
    {
        return Err(unsupported("external stylesheet"));
    }
    inspect(&doc, export)?;
    let contains_text_element = |tag| {
        doc.descendants().any(|node| {
            node.has_tag_name((SVG, tag))
                && !node.ancestors().any(|a| {
                    matches!(
                        a.tag_name().name(),
                        "metadata" | "title" | "desc" | "namedview"
                    )
                })
        })
    };
    let diagnostics = fonts::FontDiagnostics::default();
    let tree = {
        let mut options = usvg::Options {
            default_size: Size::from_wh(300.0, 150.0).unwrap(),
            font_size: 16.0,
            ..Default::default()
        };
        if contains_text_element("text") {
            diagnostics.options(&mut options)?;
        }
        usvg::Tree::from_xmltree(&doc, &options).map_err(|error| format!("Invalid SVG: {error}"))?
    };
    Ok((
        tree,
        diagnostics.finish()?,
        contains_text_element("textPath"),
    ))
}

fn matrix(t: Transform) -> Result<[f32; 6], String> {
    let values = [t.sx, t.ky, t.kx, t.sy, t.tx, t.ty];
    if !values.into_iter().all(f32::is_finite) {
        return Err("SVG transform exceeds the finite coordinate range.".into());
    }
    Ok(values)
}

fn path(data: &Path, rule: &str, stroke: bool, budget: &mut usize) -> Result<Value, String> {
    *budget += data.len();
    if *budget > MAX_SEGMENTS {
        return Err(format!(
            "SVG exceeds the {MAX_SEGMENTS}-segment normalised path limit."
        ));
    }
    let mut commands = String::new();
    for segment in data.segments() {
        match segment {
            PathSegment::MoveTo(p) => write!(commands, "M {} {} ", p.x, p.y),
            PathSegment::LineTo(p) => write!(commands, "L {} {} ", p.x, p.y),
            PathSegment::QuadTo(p, q) => write!(commands, "Q {} {} {} {} ", p.x, p.y, q.x, q.y),
            PathSegment::CubicTo(p, q, r) => write!(
                commands,
                "C {} {} {} {} {} {} ",
                p.x, p.y, q.x, q.y, r.x, r.y
            ),
            PathSegment::Close => write!(commands, "Z "),
        }
        .expect("writing to String cannot fail");
    }
    Ok(json!({"commands": commands, "rule": rule, "stroke": stroke}))
}

fn clip(clip_path: &usvg::ClipPath, budget: &mut usize, depth: usize) -> Result<Value, String> {
    if depth > MAX_DEPTH {
        return Err("SVG exceeds clip nesting limits.".into());
    }
    Ok(json!({
        "transform": matrix(clip_path.transform())?,
        "content": group(clip_path.root(), budget, depth + 1)?,
        "clip": clip_path.clip_path().map(|nested| clip(nested, budget, depth + 1)).transpose()?,
    }))
}

fn group(g: &usvg::Group, budget: &mut usize, depth: usize) -> Result<Value, String> {
    if depth > MAX_DEPTH {
        return Err("SVG exceeds normalised nesting limits.".into());
    }
    if g.mask().is_some() || !g.filters().is_empty() {
        return Err(unsupported("mask or filter"));
    }
    let mut paths = Vec::new();
    let mut groups = Vec::new();
    if g.opacity().get() > 0.0 {
        for node in g.children() {
            match node {
                usvg::Node::Group(child) => groups.push(group(child, budget, depth + 1)?),
                usvg::Node::Path(p) if p.is_visible() => {
                    let mut shapes = Vec::new();
                    if let Some(fill) = p.fill().filter(|fill| fill.opacity().get() > 0.0) {
                        if !matches!(fill.paint(), usvg::Paint::Color(_)) {
                            return Err(unsupported("non-solid fill"));
                        }
                        let rule = if fill.rule() == usvg::FillRule::EvenOdd {
                            "evenodd"
                        } else {
                            "nonzero"
                        };
                        shapes.push(path(p.data(), rule, false, budget)?);
                    }
                    if let Some(stroke) = p.stroke().filter(|stroke| stroke.opacity().get() > 0.0) {
                        if !matches!(stroke.paint(), usvg::Paint::Color(_)) {
                            return Err(unsupported("non-solid stroke"));
                        }
                        // Stroke in local coordinates before applying the element's affine transform.
                        let resolution =
                            (PathStroker::compute_resolution_scale(&p.abs_transform()) * 128.0)
                                .clamp(1.0, 8192.0);
                        let mut pen = stroke.to_tiny_skia();
                        let mut dashed = None;
                        if let Some(dash) = pen.dash.take() {
                            dashed = Some(
                                p.data()
                                    .dash(&dash, resolution)
                                    .ok_or("Cannot expand SVG dash pattern.")?,
                            );
                        }
                        let centreline = dashed.as_ref().unwrap_or(p.data());
                        let outline = centreline
                            .stroke(&pen, resolution)
                            .ok_or("Cannot expand SVG stroke.")?;
                        shapes.push(path(&outline, "nonzero", true, budget)?);
                    }
                    paths.extend(shapes);
                }
                usvg::Node::Path(_) => (),
                usvg::Node::Text(text) => groups.push(group(text.flattened(), budget, depth + 1)?),
                usvg::Node::Image(_) => return Err(unsupported("raster image or raster glyph")),
            }
        }
    }
    Ok(json!({
        "transform": matrix(g.transform())?, "paths": paths, "groups": groups,
        "clip": g.clip_path().map(|c| clip(c, budget, depth + 1)).transpose()?,
    }))
}

#[wasm_bindgen]
pub fn normalise_svg(source: &str) -> Result<String, String> {
    let (tree, warnings, text_on_path) = tree(source, false)?;
    Ok(json!({
        "root": group(tree.root(), &mut 0, 0)?,
        "viewport": [tree.size().width(), tree.size().height()],
        "warnings": warnings,
        "textOnPath": text_on_path,
    })
    .to_string())
}

#[wasm_bindgen]
pub fn check_svg_export(source: &str) -> Result<(), String> {
    tree(source, true)?;
    Ok(())
}
