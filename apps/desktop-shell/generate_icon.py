from pathlib import Path
from PIL import Image, ImageDraw


def draw_icon(size: int) -> Image.Image:
    scale = 4
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    radius = int(s * 0.22)
    draw.rounded_rectangle([0, 0, s - 1, s - 1], radius=radius, fill=(154, 52, 18, 255))

    pad_x = s * 0.22
    top_y = s * 0.26
    bot_y = s * 0.72
    mid_x = s * 0.50
    dip_y = s * 0.32
    bot_dip_y = s * 0.78
    stroke = max(2, int(s * 0.055))

    left_page = [
        (pad_x, top_y),
        (mid_x, dip_y),
        (mid_x, bot_dip_y),
        (pad_x, bot_y),
    ]
    right_page = [
        (mid_x, dip_y),
        (s - pad_x, top_y),
        (s - pad_x, bot_y),
        (mid_x, bot_dip_y),
    ]
    draw.polygon(left_page, outline=(255, 255, 255, 255), width=stroke)
    draw.polygon(right_page, outline=(255, 255, 255, 255), width=stroke)
    draw.line([(mid_x, dip_y), (mid_x, bot_dip_y)], fill=(255, 255, 255, 255), width=stroke)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    out_path = Path(__file__).resolve().parents[2] / "packaging" / "icon.ico"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sizes = [256, 128, 64, 48, 32, 16]
    images = [draw_icon(sz) for sz in sizes]
    images[0].save(out_path, format="ICO", sizes=[(sz, sz) for sz in sizes], append_images=images[1:])
    print(f"Wrote {out_path} ({out_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
