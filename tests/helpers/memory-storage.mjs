// Methods live on the prototype so Object.keys(localStorage) lists stored keys.
export function createMemoryStorage() {
    return Object.create({
        getItem(key) {
            return Object.hasOwn(this, key) ? this[key] : null;
        },
        setItem(key, value) {
            this[key] = String(value);
        },
        removeItem(key) {
            delete this[key];
        },
    });
}
