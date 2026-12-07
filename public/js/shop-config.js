/* ==========================================================
   SHOP CONFIG (cart.html aur checkout.html dono yahin se padhte hain)
   Yahan ek baar badlo, dono jagah lag jayega.
   ========================================================== */
window.SHOP_CONFIG = {
    deliveryFee: 40,            // delivery ki listed fee (0 = row chhup jayegi)
    freeDeliveryAbove: 0,       // 0 = hamesha FREE; 199 = ₹199 se upar FREE, kam par fee lagegi
    marketplaceFee: 0,          // 5 karoge to "Marketplace Fee" row dikhegi
    deliveryDays: 3,

    // ----- Payment (checkout.html) -----
    upiId: '',                  // APNA UPI ID likho, jaise 'name@okaxis'. Khali = UPI option band
    payeeName: 'Indian Celebration',
    codEnabled: true            // false karoge to Cash on Delivery option nahi dikhega
};
