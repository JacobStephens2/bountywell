// History view: calendar, streaks, and day-detail drill-down

import * as storage from './storage.js';
import { getHistoryCalendar } from './history-calendar.js';
import { trapFocus } from './focus-trap.js';

export class HistoryView {
    // The cached 2.1.6 tracker supplies Categories directly.
    constructor(app, resolvePlan = () => ({ categories: app.categories })) {
        this.app = app;
        this.resolvePlan = resolvePlan;
        this._escHandler = null;
        this._releaseFocus = null;
    }

    open() {
        this.render();
    }

    close() {
        const modal = document.querySelector('.history-modal');
        if (modal) modal.remove();
        if (this._releaseFocus) { this._releaseFocus(); this._releaseFocus = null; }
        if (this._escHandler) {
            document.removeEventListener('keydown', this._escHandler);
            this._escHandler = null;
        }
    }

    render(requestedMonth) {
        this.close();

        const personId = this.app.currentProfile;
        const { categories } = this.resolvePlan(personId);
        const { month, previous, next, leadingBlankCount, trailingBlankCount, days, daysTracked, completeDays, streak } = getHistoryCalendar({
            today: new Date(),
            requestedMonth,
            log: storage.loadData(personId),
            categories,
        });
        const monthName = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

        // Build calendar cells
        let calendarHtml = '';
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        dayNames.forEach(day => {
            calendarHtml += `<div class="history-day-header">${day}</div>`;
        });

        const blankCell = '<div class="history-day empty"></div>';
        calendarHtml += blankCell.repeat(leadingBlankCount);

        for (const { date, isToday, canEdit, percentage, blankBefore } of days) {
            calendarHtml += blankCell.repeat(blankBefore);
            const hasData = percentage !== null;
            let colorClass = 'history-day-none';
            if (hasData) {
                if (percentage >= 100) colorClass = 'history-day-full';
                else if (percentage >= 75) colorClass = 'history-day-high';
                else if (percentage >= 50) colorClass = 'history-day-mid';
                else if (percentage > 0) colorClass = 'history-day-low';
            }

            const futureClass = canEdit ? '' : 'future';
            const todayClass = isToday ? 'today' : '';
            const dataClass = hasData ? 'has-data' : '';
            const clickable = canEdit ? 'clickable' : '';

            calendarHtml += `
                <div class="history-day ${colorClass} ${futureClass} ${todayClass} ${dataClass} ${clickable}"
                     ${hasData ? `title="${percentage}% complete — click to edit"` : canEdit ? 'title="Click to edit"' : ''}>
                    <span class="history-day-number">${date.getDate()}</span>
                    ${hasData ? `<span class="history-day-pct">${percentage}%</span>` : ''}
                </div>
            `;
        }
        calendarHtml += blankCell.repeat(trailingBlankCount);

        const modal = document.createElement('div');
        modal.className = 'history-modal';
        modal.innerHTML = `
            <div class="history-content">
                <div class="history-header">
                    <h3>History</h3>
                    <button class="history-close-btn" aria-label="Close history">&times;</button>
                </div>

                <div class="history-stats">
                    <div class="history-stat">
                        <span class="history-stat-value">${streak}</span>
                        <span class="history-stat-label">Day Streak</span>
                    </div>
                    <div class="history-stat">
                        <span class="history-stat-value">${completeDays}</span>
                        <span class="history-stat-label">Perfect Days</span>
                    </div>
                    <div class="history-stat">
                        <span class="history-stat-value">${daysTracked}</span>
                        <span class="history-stat-label">Days Tracked</span>
                    </div>
                </div>

                <div class="history-nav">
                    <button class="history-nav-btn history-prev ${previous ? '' : 'disabled'}"
                            aria-label="Previous month"
                            ${previous ? '' : 'disabled'}>&larr;</button>
                    <span class="history-month-label">${monthName}</span>
                    <button class="history-nav-btn history-next ${next ? '' : 'disabled'}"
                            aria-label="Next month"
                            ${next ? '' : 'disabled'}>&rarr;</button>
                </div>

                <div class="history-calendar">
                    ${calendarHtml}
                </div>

                <div class="history-legend">
                    <span class="history-legend-item"><span class="history-legend-color history-day-none"></span> No data</span>
                    <span class="history-legend-item"><span class="history-legend-color history-day-low"></span> &lt;50%</span>
                    <span class="history-legend-item"><span class="history-legend-color history-day-mid"></span> 50-74%</span>
                    <span class="history-legend-item"><span class="history-legend-color history-day-high"></span> 75-99%</span>
                    <span class="history-legend-item"><span class="history-legend-color history-day-full"></span> 100%</span>
                </div>

                <p class="history-hint">Tap a day to edit its entries</p>
            </div>
        `;

        document.body.appendChild(modal);

        // Animate in
        requestAnimationFrame(() => modal.classList.add('show'));
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        this._releaseFocus = trapFocus(modal);

        // Event listeners
        modal.querySelector('.history-close-btn').addEventListener('click', () => this.close());
        modal.addEventListener('click', (e) => {
            if (e.target === modal) this.close();
        });

        if (previous) {
            modal.querySelector('.history-prev').addEventListener('click', () => {
                this.render(previous);
            });
        }

        if (next) {
            modal.querySelector('.history-next').addEventListener('click', () => {
                this.render(next);
            });
        }

        modal.querySelectorAll('.history-day:not(.empty)').forEach((cell, index) => {
            const { date, canEdit } = days[index];
            if (!canEdit) return;
            cell.addEventListener('click', () => {
                this.close();
                this.app.navigateToDate(date);
            });
        });

        this._escHandler = (e) => {
            if (e.key === 'Escape') this.close();
        };
        document.addEventListener('keydown', this._escHandler);
    }
}
