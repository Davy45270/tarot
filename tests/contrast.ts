function luminance(channels: readonly number[]) {
    const [red, green, blue] = channels.map(channel => {
        const value = channel / 255;
        return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    });
    return .2126 * red! + .7152 * green! + .0722 * blue!;
}

export function contrast(foreground: readonly number[], background: readonly number[]) {
    const light = luminance(foreground);
    const dark = luminance(background);
    return (Math.max(light, dark) + .05) / (Math.min(light, dark) + .05);
}
