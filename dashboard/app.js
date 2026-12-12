document.addEventListener('DOMContentLoaded', function() {
    const app = document.getElementById('app');
    const board = document.getElementById('board');
    const tbody = board.querySelector('tbody');
    const detailPanel = document.getElementById('detail-panel');
    const closeDetail = document.getElementById('close-detail');
    const categoryFilter = document.getElementById('category-filter');
    const chainFilter = document.getElementById('chain-filter');
    const searchInput = document.getElementById('search');
    const sortSelect = document.getElementById('sort-select');
    
    let currentData = [];
    let filteredData = [];
    
    function formatCurrency(amount) {
        if (!amount || amount <= 0) return '$0';
        if (amount >= 1e12) return `$${(amount / 1e12).toFixed(2)}T`;
        if (amount >= 1e9) return `$${(amount / 1e9).toFixed(2)}B`;
        if (amount >= 1e6) return `$${(amount / 1e6).toFixed(2)}M`;
        if (amount >= 1e3) return `$${(amount / 1e3).toFixed(2)}K`;
        return `$${amount.toFixed(2)}`;
    }
    
    function formatPct(value) {
        if (value === null) return '-';
        const sign = value >= 0 ? '+' : '';
        return `${sign}${value.toFixed(1)}%`;
    }
    
    function initFilters() {
        const categories = [...new Set(currentData.map(row => row.category).filter(Boolean))];
        const chains = [...new Set(currentData.flatMap(row => row.chains))];
        
        categoryFilter.innerHTML = '<option value="">All Categories</option>';
        chains.forEach(chain => {
            const option = document.createElement('option');
            option.value = chain;
            option.textContent = chain;
            chainFilter.appendChild(option);
        });
        
        categories.forEach(category => {
            const option = document.createElement('option');
            option.value = category;
            option.textContent = category;
            categoryFilter.appendChild(option);
        });
    }
    
    function filterAndSort() {
        let filtered = [...currentData];
        
        if (categoryFilter.value) {
            filtered = filtered.filter(row => row.category === categoryFilter.value);
        }
        
        if (chainFilter.value) {
            filtered = filtered.filter(row => row.chains.includes(chainFilter.value));
        }
        
        if (searchInput.value) {
            const search = searchInput.value.toLowerCase();
            filtered = filtered.filter(row => 
                row.name.toLowerCase().includes(search) ||
                row.slug.toLowerCase().includes(search) ||
                (row.category && row.category.toLowerCase().includes(search))
            );
        }
        
        filtered.sort((a, b) => {
            switch (sortSelect.value) {
                case 'implied':
                    return b.implied_value_usd - a.implied_value_usd;
                case 'tvl':
                    return b.tvl_usd - a.tvl_usd;
                case 'growth':
                    return (b.change_7d || 0) - (a.change_7d || 0);
                case 'age':
                    return (a.age_days || 0) - (b.age_days || 0);
                default:
                    return 0;
            }
        });
        
        filteredData = filtered;
        renderBoard();
    }
    
    function renderBoard() {
        tbody.innerHTML = '';
        
        filteredData.forEach(row => {
            const tr = document.createElement('tr');
            tr.dataset.slug = row.slug;
            
            const uncertainty = row.implied_value_usd * 0.1;
            const uncertaintyBand = `${formatCurrency(uncertainty)} (${formatPct(uncertainty / row.implied_value_usd * 100)})`;
            
            tr.innerHTML = `
                <td class="rank">#${row.rank}</td>
                <td class="protocol-name">${row.name}</td>
                <td class="chain">${row.chains[0] || 'N/A'}</td>
                <td class="category">${row.category || 'N/A'}</td>
                <td class="value">${formatCurrency(row.implied_value_usd)}</td>
                <td class="uncertainty">${uncertaintyBand}</td>
            `;
            
            tr.addEventListener('click', () => showDetail(row));
            tbody.appendChild(tr);
        });
    }
    
    function showDetail(row) {
        document.getElementById('detail-name').textContent = row.name;
        
        const modelBreakdown = document.createElement('div');
        modelBreakdown.className = 'model-breakdown';
        modelBreakdown.innerHTML = `
            <h3>Model Breakdown</h3>
            <div class="model-item">
                <span>Base Value (TVL × 0.25)</span>
                <span>${formatCurrency(row.tvl_usd * 0.25)}</span>
            </div>
            <div class="model-item">
                <span>Growth Multiplier</span>
                <span>${row.growth_multiplier.toFixed(4)}</span>
            </div>
            <div class="model-item">
                <span>Maturity Multiplier</span>
                <span>${row.maturity_multiplier.toFixed(4)}</span>
            </div>
            <div class="model-item">
                <span>Protocol Age</span>
                <span>${row.age_days ? `${row.age_days} days` : 'Unknown'}</span>
            </div>
        `;
        
        const farmPlan = document.createElement('div');
        farmPlan.className = 'farm-plan';
        farmPlan.innerHTML = '<h3>Farm Plan</h3>';
        
        const farmSteps = [
            "Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.",
            "Deposit $100 of USDC into the protocol on its main chain and keep the position open.",
            "Make one qualifying action each week, such as a deposit, a borrow, or a swap.",
            "Hold the position for at least 30 days so the activity is counted in more than one snapshot.",
            "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.",
            "Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it."
        ];
        
        farmSteps.forEach((step, index) => {
            const stepDiv = document.createElement('div');
            stepDiv.className = 'farm-step';
            stepDiv.innerHTML = `
                <div class="farm-step-text">${index + 1}. ${step}</div>
                <div class="farm-step-meta">Cost: $100 capital + ~$4 gas. Time: 15 min setup + 10 min/week</div>
            `;
            farmPlan.appendChild(stepDiv);
        });
        
        const detailContent = document.querySelector('.detail-content');
        detailContent.innerHTML = '';
        detailContent.appendChild(modelBreakdown);
        detailContent.appendChild(farmPlan);
        
        detailPanel.classList.add('active');
    }
    
    function initTotals() {
        document.getElementById('watchlist-count').textContent = window.TOKEN_DATA.watchlist_size;
        document.getElementById('board-count').textContent = window.TOKEN_DATA.board_size;
        document.getElementById('early-count').textContent = window.TOKEN_DATA.early_size;
        document.getElementById('live-count').textContent = window.TOKEN_DATA.live_size;
    }
    
    closeDetail.addEventListener('click', () => {
        detailPanel.classList.remove('active');
    });
    
    categoryFilter.addEventListener('change', filterAndSort);
    chainFilter.addEventListener('change', filterAndSort);
    searchInput.addEventListener('input', filterAndSort);
    sortSelect.addEventListener('change', filterAndSort);
    
    if (window.TOKEN_DATA) {
        currentData = window.TOKEN_DATA.rows;
        initFilters();
        filterAndSort();
        initTotals();
        app.setAttribute('aria-busy', 'false');
    } else {
        console.error('TOKEN_DATA not found');
    }
});