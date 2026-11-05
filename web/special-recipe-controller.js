export function createSpecialRecipeController({ grid, selectedNames, renderRecipeCount, save }) {
    function attach() {
        if (!grid) return;
        grid.addEventListener('change', event => {
            const name = event.target.dataset.special;
            if (!name) return;
            if (event.target.checked) selectedNames.add(name);
            else selectedNames.delete(name);
            const card = event.target.closest('.special-recipe-card');
            if (card) {
                card.classList.toggle('active', event.target.checked);
                card.querySelector?.('.special-status-badge')?.remove?.();
            }
            renderRecipeCount();
            save();
        });
    }
    return { attach };
}
