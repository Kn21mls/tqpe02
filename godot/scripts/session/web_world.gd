extends Node
## PCKs stay mounted for this page's lifetime. Browser caching uses only the
## immutable digest URL, not user:// (which would duplicate the map in IndexedDB).
signal progress(received: int, total: int)

const MANIFEST := "res://assets/generated/web_world.json"
const MAX_BYTES := 96 * 1024 * 1024
static var _mounted := {}
static var _retry := {}
var _request: HTTPRequest
var _browser_transfer: JavaScriptObject
var _received := 0
var _total := 0
var _partial := ""
var _last_bytes := 0

func prepare(solo: bool) -> bool:
	if not FileAccess.file_exists(MANIFEST): return false
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string(MANIFEST))
	if not data is Dictionary or data.get("version") != 1: return false
	var location := JavaScriptBridge.get_interface("location")
	if not location: return false
	var path := str(location.pathname)
	var directory := str(location.origin) + path.left(path.rfind("/") + 1)
	if not (directory.begins_with("https://") or directory.begins_with("http://")):
		return false
	var pending: Array[String] = []
	for key: String in ["shared", "solo"] if solo else ["shared"]:
		var pack: Dictionary = data.get(key, {})
		var size := int(pack.get("size", 0))
		var digest := str(pack.get("sha256", ""))
		if size <= 0 or size > MAX_BYTES or digest.length() != 64 or not digest.is_valid_hex_number():
			return false
		if not _mounted.has(digest):
			pending.append(key)
			_total += size
	if pending.is_empty(): return true
	progress.emit(0, _total)
	for key in pending:
		var pack: Dictionary = data[key]
		var name := "rc07-%s-%s.pck" % [key,pack.sha256]
		var url := directory + name
		# A proxy can cache a damaged 200 response under the immutable URL.
		# Retry only on a new Play click, bypassing that cached response.
		if _retry.has(pack.sha256):
			url += "?retry=" + str(Time.get_ticks_usec())
		if not await _download(url, "/tmp/" + name, pack.sha256, int(pack.size)):
			_retry[pack.sha256] = true
			return false
		_retry.erase(pack.sha256)
		_mounted[pack.sha256] = true
		_received += int(pack.size)
		progress.emit(_received, _total)
	return true

func _download(url: String, path: String, digest: String, size: int) -> bool:
	_partial = path
	# The release hook drains the browser stream independently of rendered
	# frames. Both paths use the same SHA256 and PCK mount validation below.
	var browser := JavaScriptBridge.get_interface("nisWorldPackTransfer")
	var ok := false
	if browser != null:
		ok = await _download_browser(browser, url, size)
	else:
		ok = await _download_http(url, path, size)
	if not ok or not is_inside_tree() or not mount_verified(path, digest, size): return false
	_partial = ""
	return true

func _download_browser(browser: JavaScriptObject, url: String, size: int) -> bool:
	_browser_transfer = browser.start(url, size)
	if _browser_transfer == null: return false
	set_process(true)
	while is_inside_tree() and str(_browser_transfer.state) == "pending":
		await get_tree().process_frame
	if not is_inside_tree(): return false
	set_process(false)
	var ready := str(_browser_transfer.state) == "ready"
	_browser_transfer = null
	return ready

func _download_http(url: String, path: String, size: int) -> bool:
	_request = HTTPRequest.new()
	_request.download_file = path
	_request.download_chunk_size = 1024 * 1024
	_request.body_size_limit = size
	_request.accept_gzip = false
	_request.max_redirects = 0
	_request.timeout = 120.0
	add_child(_request)
	if _request.request(url) != OK: return false
	set_process(true)
	var result: Array = await _request.request_completed
	set_process(false)
	_request.queue_free()
	_request = null
	return is_inside_tree() and result[0] == HTTPRequest.RESULT_SUCCESS and result[1] == 200

static func mount_verified(path: String, digest: String, size: int) -> bool:
	var file := FileAccess.open(path, FileAccess.READ)
	if not file or file.get_length() != size: return false
	file.close()
	# The digest lives in the original menu PCK, not in an untrusted response.
	return FileAccess.get_sha256(path) == digest and ProjectSettings.load_resource_pack(path, false)

func _process(_delta: float) -> void:
	var downloaded := 0
	if _browser_transfer:
		downloaded = int(_browser_transfer.received)
	elif _request:
		downloaded = _request.get_downloaded_bytes()
	else:
		return
	var current := mini(_received + downloaded, _total - 1)
	if current > _last_bytes:
		_last_bytes = current
		progress.emit(current, _total)

func _exit_tree() -> void:
	if _browser_transfer: _browser_transfer.cancel()
	if _request: _request.cancel_request()
	if not _partial.is_empty() and FileAccess.file_exists(_partial):
		DirAccess.remove_absolute(_partial)
