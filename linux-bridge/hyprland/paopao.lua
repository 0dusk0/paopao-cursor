-- Optional Hyprland Lua bindings. Native cursor tracking needs no bindings.
-- Pass through all mouse input and publish only button edges and scroll ticks.
for key, name in pairs({ ["mouse:272"]="left", ["mouse:274"]="middle", ["mouse:273"]="right" }) do
    hl.bind(key, hl.dsp.event("paopao:" .. name .. "-down"), {non_consuming=true, ignore_mods=true})
    hl.bind(key, hl.dsp.event("paopao:" .. name .. "-up"), {non_consuming=true, ignore_mods=true, release=true})
end
hl.bind("mouse_up", hl.dsp.event("paopao:scroll-up"), {non_consuming=true, ignore_mods=true})
hl.bind("mouse_down", hl.dsp.event("paopao:scroll-down"), {non_consuming=true, ignore_mods=true})
hl.bind("ALT + SHIFT + D", hl.dsp.event("paopao:toggle"), {non_consuming=true})
