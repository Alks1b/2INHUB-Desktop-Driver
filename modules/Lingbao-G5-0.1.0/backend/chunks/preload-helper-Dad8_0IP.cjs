var __vitePreload = function preload(baseModule, deps, importerUrl) {
	function handlePreloadError(err) {
		const e = new Event("vite:preloadError", { cancelable: true });
		e.payload = err;
		window.dispatchEvent(e);
		if (!e.defaultPrevented) throw err;
	}
	return Promise.resolve().then((res) => {
		for (const item of res || []) {
			if (item.status !== "rejected") continue;
			handlePreloadError(item.reason);
		}
		return baseModule().catch(handlePreloadError);
	});
};
Object.defineProperty(exports, "__vitePreload", {
	enumerable: true,
	get: function() {
		return __vitePreload;
	}
});
