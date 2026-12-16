Component({
  properties: {
    product: { type: Object, value: {} },
    approved: { type: Boolean, value: false }
  },
  methods: {
    onTap() {
      this.triggerEvent('tap', { id: this.data.product._id });
    }
  }
});
