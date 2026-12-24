const DATABASE_NAME = "scholarmarket-offline-library";
const DATABASE_VERSION = 1;
const STORE_NAME = "materials";

function getStorageId(ownerId, materialId) {
  if (!ownerId || !materialId) throw new Error("A wallet address and material ID are required.");
  return `${String(ownerId).toLowerCase()}:${String(materialId)}`;
}

function openDatabase() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Offline storage is not available in this browser."));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      const store = database.objectStoreNames.contains(STORE_NAME)
        ? request.transaction.objectStore(STORE_NAME)
        : database.createObjectStore(STORE_NAME, { keyPath: "id" });
      if (!store.indexNames.contains("ownerId")) store.createIndex("ownerId", "ownerId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to open offline storage."));
    request.onblocked = () => reject(new Error("Offline storage is blocked by another open tab."));
  });
}

async function transact(mode, action) {
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    let result;

    try {
      result = action(store);
    } catch (error) {
      database.close();
      reject(error);
      return;
    }

    transaction.oncomplete = () => {
      database.close();
      resolve(result instanceof IDBRequest ? result.result : result);
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Unable to update offline storage."));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error("Offline storage transaction was aborted."));
    };
  });
}

export async function saveOfflineMaterial({ id, ownerId, title, fileName, contentType, blob }) {
  if (typeof Blob === "undefined" || !(blob instanceof Blob)) {
    throw new Error("A downloaded file is required for offline storage.");
  }

  const material = {
    id: getStorageId(ownerId, id),
    materialId: String(id),
    ownerId: String(ownerId).toLowerCase(),
    title: title || fileName || "Untitled material",
    fileName: fileName || title || "material",
    contentType: contentType || blob.type || "application/octet-stream",
    blob,
    savedAt: new Date().toISOString(),
  };
  await transact("readwrite", (store) => store.put(material));
  return material;
}

export async function listOfflineMaterials(ownerId) {
  if (!ownerId) throw new Error("A wallet address is required to open offline materials.");
  const materials = await transact("readonly", (store) =>
    store.index("ownerId").getAll(String(ownerId).toLowerCase())
  );
  return materials.sort((left, right) => right.savedAt.localeCompare(left.savedAt));
}

export async function getOfflineMaterial(ownerId, id) {
  return transact("readonly", (store) => store.get(getStorageId(ownerId, id)));
}

export async function removeOfflineMaterial(ownerId, id) {
  await transact("readwrite", (store) => store.delete(getStorageId(ownerId, id)));
}
