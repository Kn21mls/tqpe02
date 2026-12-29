extends RefCounted
## Wire-compatible with hunt-station.js. Only the solo round owns a writable
## state. In a stepped room the UI reads the last state accepted by the server.

const ORDER := [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]
const MASK := [3, 7, 6]
const KIND := ["sequence", "balance", "diagnose"]

static func _imul(x: int, y: int) -> int:
	# Math.imul, unsigned result for JS's >>>.
	return (((x & 65535) * y) + (((x >> 16) * (y & 65535)) << 16)) & 0xffffffff

static func task(run_seed: int, index: int, stage: int, sync: bool, classic := false, varied := true) -> Dictionary:
	var kind: String = KIND[(run_seed + index) % 3] if varied else "sequence"
	var legacy_draw := (run_seed * 17 + index * 11) % 29
	var draw := _imul(run_seed ^ _imul(index + 1, 0x9e3779b9), 0x85ebca6b)
	draw = _imul(draw ^ (draw >> 16), 0xc2b2ae35)
	draw = (draw ^ (draw >> 13)) & 0xffffffff
	var variant := (draw % 6 + stage * (1 + (draw >> 12) % 5)) % 6
	var normal := 1 if classic else (3 if kind == "diagnose" else 2)
	var timing := sync and not classic and index % 3 == (run_seed / 3) % 3
	var stages := normal + int(timing)
	if timing and stage == normal:
		return {"kind": "sync", "stages": stages, "order": ORDER[draw % 6]}
	if kind == "sequence":
		var seq: Array = ORDER[(run_seed + index) % 6 if classic else variant].duplicate()
		if stage > 0:
			seq.append(int(seq[2]) % 3 + 1)
		return {"kind": kind, "stages": stages, "sequence": seq}
	if kind == "balance":
		var start: int = [1, 3, 5, 2, 6, 4, 0][legacy_draw % 7] if classic else [3, 2, 6, 5][(draw + stage * (1 + (draw >> 18) % 3)) % 4]
		return {"kind": kind, "stages": stages, "initial": start}
	var answer := legacy_draw % 3 if classic else (draw >> 8) % 3
	if not classic:
		for i in stage:
			answer = (answer + 1 + ((draw >> (24 + i)) & 1)) % 3
	var sample: Array = ORDER[variant]
	var choices := [sample, [sample[1], sample[0], sample[2]]]
	choices.insert(answer, [sample[2], sample[1], sample[0]])
	return {"kind": kind, "stages": stages, "sample": sample, "choices": choices}

static func preview_ms(t: Dictionary) -> int:
	return 1850 + (t.sequence.size() - 3) * 350 if t.kind == "sequence" else 0

static func open(t: Dictionary, now: int) -> Dictionary:
	return {"stage": 0, "inputs": [], "revision": 0, "readyAt": now + preview_ms(t), "miss": false}

static func lights(t: Dictionary, inputs: Array) -> int:
	var bits: int = t.initial
	for key in inputs:
		bits ^= int(MASK[int(key) - 1])
	return bits

static func pulse(t: Dictionary, state: Dictionary, now: int, actor: String) -> Dictionary:
	var elapsed := maxi(0, now - int(state.readyAt))
	var slot := elapsed / 2200
	var phase := elapsed % 2200
	var other := 2 if phase < 700 else (0 if phase < 1900 else 1)
	return {"pair": [t.order[slot % 3], t.order[(slot + other) % 3]], "slot": slot, "phase": phase,
		"used": int(state.get("slot", -1)) == slot and state.get("by", null) == actor}

static func step(t: Dictionary, state: Dictionary, key: int, now: int, actor: String) -> Dictionary:
	if key < 1 or key > 3 or now < state.readyAt or state.stage >= t.stages:
		return {}
	var next := state.duplicate(true)
	next.revision += 1
	next.miss = false
	if t.kind == "sync":
		var p := pulse(t, state, now, actor)
		if p.used:
			return {}
		if p.pair[0] != key or p.phase < 700 or p.phase >= 2050:
			next.miss = true
			next.readyAt = now + 1000
			next.erase("slot")
			next.erase("by")
		elif state.inputs.size() == 1:
			next.stage += 1
			next.inputs = []
			next.readyAt = now + 650
		else:
			next.inputs = [key]
			next.slot = p.slot
			next.by = actor
		return next
	var solved := false
	next.inputs.append(key)
	match t.kind:
		"balance":
			solved = lights(t, next.inputs) == 7
			next.miss = not solved and next.inputs.size() >= 12
		"sequence":
			next.miss = key != t.sequence[next.inputs.size() - 1]
			solved = not next.miss and next.inputs.size() == t.sequence.size()
		"diagnose":
			var answer: Array = t.sample.duplicate()
			answer.reverse()
			solved = answer == t.choices[key - 1]
			next.miss = not solved
	if solved:
		next.stage += 1
	next.readyAt = now + (1000 + preview_ms(t) if next.miss else (240 if not solved else (2200 if t.kind == "sequence" else 650)))
	if solved or next.miss:
		next.inputs = []
	return next
