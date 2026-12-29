// What kind of floor a material of the school is. New floors carry the kind in
// front of their own name ("floor_f2 · V104 • Линолеум"); the carpets of the
// rebuilt wings lie five millimetres over the old corridor floor and act as it.
export const floorKind = name => /^NIS2  \|  (floor|rose|taupe)$/.test(name) ? 'floor_f2' : name.split(' · ')[0];
