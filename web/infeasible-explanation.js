export function buildInfeasibleExplanationMarkup(options) {
    const {
        currentRv, isVietnamese: isVi, isLevelUp, targetRv, isSeason, wantsSauce, wantsHotpot,
        hasSpecialGinseng, eventPlots, seasonRadishPlots, seasonPepperPlots, totalFarmland,
        ownedCounts, currentAniimoCap, maxAniimo, renderFacilityIcon, renderItemIcon,
    } = options;
    const causes = [];

    if (wantsSauce && hasSpecialGinseng) {
        causes.push({
            icons: [renderFacilityIcon('Simmering Pot'), renderItemIcon('ginseng_porridge'), renderItemIcon(options.wantsSauceItem || 'pine_needle_ginger_candy')],
            title: isVi ? 'Tranh chấp Nồi Hầm (Simmering Pot)' : 'Simmering Pot Contention',
            desc: isVi
                ? `Bạn sở hữu <strong>${ownedCounts['Simmering Pot'] || 2} Nồi Hầm</strong>, nhưng đang bị yêu cầu đồng thời bởi <strong>Cháo Nhân Sâm</strong> và công thức sự kiện (<strong>Đường Phèn</strong>). Solver không thể đáp ứng cả hai cùng lúc với tài nguyên hiện tại.`
                : `You own <strong>${ownedCounts['Simmering Pot'] || 2} Simmering Pots</strong>, but they are requested by both <strong>Ginseng Porridge</strong> and event <strong>Rock Candy</strong> simultaneously.`,
        });
    }

    if (wantsHotpot) {
        causes.push({
            icons: [renderFacilityIcon('Blazing Stove'), renderItemIcon(options.wantsHotpotItem || 'pine_needle_ginger_candy')],
            title: isVi ? 'Chiếm dụng Bếp Lò Rực Lửa (Blazing Stove)' : 'Blazing Stove Fully Occupied',
            desc: isVi
                ? `Bạn chỉ sở hữu <strong>${ownedCounts['Blazing Stove'] || 1} Bếp Lò Rực Lửa</strong>. Món sự kiện đang chiếm trọn cơ sở này, khiến các công thức sản xuất hoặc chuỗi cung ứng chính không thể hoạt động.`
                : `You only have <strong>${ownedCounts['Blazing Stove'] || 1} Blazing Stove</strong>. The event recipe fully locks it down, starving standard recipes.`,
        });
    }

    if (isSeason && eventPlots >= 4) {
        const c1LabelVi = options.crop1ShortVi || 'Lá Thông';
        const c2LabelVi = options.crop2ShortVi || 'Gừng Non';
        const c1LabelEn = options.crop1ShortEn || 'Frostpine';
        const c2LabelEn = options.crop2ShortEn || 'Baby Ginger';
        causes.push({
            icons: [renderFacilityIcon('Woodland'), renderFacilityIcon('Farmland'), renderItemIcon(options.crop1Slug || 'frostpine_needles'), renderItemIcon(options.crop2Slug || 'baby_ginger')],
            title: isVi ? 'Diện tích Đất Rừng Cây / Đất Nông Trại bị thu hẹp' : 'Woodland / Farmland Plot Saturation',
            desc: isVi
                ? `Đã dành <strong>${eventPlots} ô đất</strong> (${seasonRadishPlots} ô ${c1LabelVi} & ${seasonPepperPlots} ô ${c2LabelVi}; tổng Đất Nông Trại: ${totalFarmland} ô). Số ô đất còn lại không đủ để trồng nguyên liệu cho các sản phẩm chính và mục tiêu nâng cấp.`
                : `Allocated <strong>${eventPlots} plots</strong> (${seasonRadishPlots} ${c1LabelEn} & ${seasonPepperPlots} ${c2LabelEn}; total Farmland: ${totalFarmland}), leaving insufficient plots for core production and level-up.`,
        });
    }

    if (isLevelUp) {
        causes.push({
            icons: [renderFacilityIcon('Woodworking Bench'), renderFacilityIcon('Chimney Kiln')],
            title: isVi ? `Xung đột mục tiêu Nâng cấp RV ${targetRv}` : `Conflict with RV ${targetRv} Level-Up Goal`,
            desc: isVi
                ? `Chiến lược nâng cấp RV yêu cầu tập trung toàn bộ công nhân và tài nguyên vào Xưởng gỗ và Lò luyện quặng để sản xuất vật liệu nâng cấp. Sự cạnh tranh nhân lực và công suất khiến solver không thể lập lộ trình hoàn thành cấp độ với thiết lập hiện tại.`
                : `RV level-up demands full capacity on Woodworking Bench and Chimney Kiln, conflicting with other active resource demands.`,
        });
    }

    if (causes.length === 0) {
        causes.push({
            icons: [renderFacilityIcon('Simmering Pot'), renderFacilityIcon('Blazing Stove')],
            title: isVi ? 'Xung đột tài nguyên và công nhân Aniimo' : 'Resource & Aniimo Worker Bottleneck',
            desc: isVi
                ? `Sự kết hợp giữa các công thức đã chọn vượt quá giới hạn công nhân Aniimo, điện năng hoặc số lượng cơ sở hiện có.`
                : `The combination of chosen recipes exceeds current Aniimo staffing, electrical capacity, or facility counts.`,
        });
    }

    const recommendations = [];
    if (isSeason) {
        recommendations.push(`
            <li class="infeasible-rec-item">
                <span>💡</span>
                <span>${isVi ? 'Ưu tiên công thức sự kiện ít xung đột cơ sở:' : 'Switch to a low-contention event recipe:'} <strong>${isVi ? 'Nhà Bánh Gừng Lá Thông' : 'Pine Needle Gingerbread House'}</strong> ${renderItemIcon('pine_needle_gingerbread_house')} (${isVi ? 'chế biến tại Bàn Kỹ Nghệ' : 'at Crafting Table'} ${renderFacilityIcon('Crafting Table')}) ${isVi ? 'hoặc' : 'or'} <strong>${isVi ? 'Tất Bánh Gừng Hình Người' : 'Gingerbread Man Stocking'}</strong> ${renderItemIcon('gingerbread_man_stocking')} (${isVi ? 'tại Khung Cửi Ngựa Gỗ' : 'at Joy Wheel Loom'} ${renderFacilityIcon('Joy Wheel Loom')}).</span>
            </li>
        `);
        if (wantsHotpot || wantsSauce) {
            const dishToDrop = wantsHotpot ? 'pine_needle_ginger_candy' : 'gingerbread_man';
            const dishName = wantsHotpot ? (isVi ? 'Kẹo Gừng Lá Thông' : 'Pine Needle Ginger Candy') : (isVi ? 'Bánh Gừng Hình Người' : 'Gingerbread Man');
            recommendations.push(`
                <li class="infeasible-rec-item">
                    <span>💡</span>
                    <span>${isVi ? 'Bỏ chọn món đang gây tắc nghẽn:' : 'Uncheck the conflicting dish:'} <strong>${dishName}</strong> ${renderItemIcon(dishToDrop)} ${isVi ? 'để giải phóng cơ sở cho sản xuất chính hoặc nâng cấp RV.' : 'to release the facility for core production.'}</span>
                </li>
            `);
        }
        if (eventPlots > 4) {
            recommendations.push(`
                <li class="infeasible-rec-item">
                    <span>💡</span>
                    <span>${isVi ? 'Cân bằng lại số ô đất sự kiện:' : 'Rebalance festival plots:'} ${isVi ? `Giảm số ô ${options.crop1ShortVi || 'Lá Thông'} (${seasonRadishPlots}) và ${options.crop2ShortVi || 'Gừng Non'} (${seasonPepperPlots}) xuống mức cân bằng để giải phóng diện tích cho chuỗi nguyên liệu nâng cấp RV.` : `Lower ${options.crop1ShortEn || 'Frostpine'} (${seasonRadishPlots}) and ${options.crop2ShortEn || 'Baby Ginger'} (${seasonPepperPlots}) plots to free capacity for level-up materials.`}</span>
                </li>
            `);
        }
    } else {
        if (currentAniimoCap < maxAniimo) {
            recommendations.push(`
                <li class="infeasible-rec-item">
                    <span>💡</span>
                    <span>${isVi ? 'Tăng giới hạn công nhân Aniimo:' : 'Increase Aniimo worker cap:'} ${isVi ? `Hiện tại anh đang giới hạn <strong>${currentAniimoCap}/${maxAniimo}</strong> công nhân. Hãy nâng lên tối đa (${maxAniimo}) để giải phóng đủ nhân lực cho cả khâu trồng trọt và chế biến nâng cấp RV.` : `Currently capped at <strong>${currentAniimoCap}/${maxAniimo}</strong> workers. Increase to max (${maxAniimo}) to provide enough staffing for level-up.`}</span>
                </li>
            `);
        }
        recommendations.push(`
            <li class="infeasible-rec-item">
                <span>💡</span>
                <span>${isVi ? 'Điều chỉnh Chế độ điện (E-mode):' : 'Adjust Electric Mode:'} ${isVi ? 'Nếu việc kích hoạt điện lưới trên quá nhiều cơ sở gây tắc nghẽn chuỗi cung ứng, hãy thử giảm bớt số máy dùng điện hoặc chuyển sang chế độ thủ công tiêu chuẩn.' : 'Try reducing electrified machines to keep supply chains balanced.'}</span>
            </li>
        `);
    }

    return `
        <div class="infeasible-header">
            <div class="infeasible-badge-icon">⚠️</div>
            <div class="infeasible-title-box">
                <h2>${isVi ? 'Tại sao kế hoạch này không khả thi?' : 'Why is this plan infeasible?'}</h2>
                <p class="infeasible-subtitle">${isVi ? 'Bộ giải tối ưu không thể tìm thấy phương án đáp ứng đồng thời tất cả các ràng buộc đã chọn. Dưới đây là phân tích chi tiết các điểm nghẽn:' : 'The optimizer cannot satisfy all selected constraints at once. Here is the bottleneck analysis:'}</p>
            </div>
        </div>
        <div class="infeasible-causes-container">
            ${causes.map(cause => `
                <div class="infeasible-cause-item">
                    <div class="infeasible-visual-icons">${cause.icons.join('')}</div>
                    <div class="infeasible-cause-text"><strong>${cause.title}</strong>: ${cause.desc}</div>
                </div>
            `).join('')}
        </div>
        <div class="infeasible-recommendations-box">
            <div class="infeasible-rec-title">
                <span>✨</span>
                <span>${isVi ? 'Đề xuất hành động để giải quyết:' : 'Recommended Actions to Fix:'}</span>
            </div>
            <ul class="infeasible-rec-list">${recommendations.join('')}</ul>
        </div>
    `;
}
