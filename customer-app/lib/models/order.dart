class CartItem {
  final String menuItemId;
  final String name;
  final double unitPrice;
  int quantity;

  CartItem({
    required this.menuItemId,
    required this.name,
    required this.unitPrice,
    this.quantity = 1,
  });

  double get totalPrice => unitPrice * quantity;
}

class OrderSummary {
  final String id;
  final String orderNumber;
  final String status;
  final double totalAmount;
  final DateTime createdAt;
  final String restaurantName;

  const OrderSummary({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.totalAmount,
    required this.createdAt,
    required this.restaurantName,
  });

  factory OrderSummary.fromJson(Map<String, dynamic> json) => OrderSummary(
        id: json['id'] as String,
        orderNumber: json['orderNumber'] as String,
        status: json['status'] as String,
        totalAmount: (json['totalAmount'] as num).toDouble(),
        createdAt: DateTime.parse(json['createdAt'] as String),
        restaurantName: (json['restaurant'] as Map<String, dynamic>)['name'] as String,
      );
}

class OrderDetail extends OrderSummary {
  final List<OrderItem> items;
  final double deliveryFee;
  final double subtotal;
  final String deliveryAddress;
  final String? checkoutUrl;
  final DateTime? paymentInitiatedAt;

  const OrderDetail({
    required super.id,
    required super.orderNumber,
    required super.status,
    required super.totalAmount,
    required super.createdAt,
    required super.restaurantName,
    required this.items,
    required this.deliveryFee,
    required this.subtotal,
    required this.deliveryAddress,
    this.checkoutUrl,
    this.paymentInitiatedAt,
  });

  factory OrderDetail.fromJson(Map<String, dynamic> json) {
    final summary = OrderSummary.fromJson(json);
    final latestIntent = (json['paymentIntents'] as List<dynamic>?)
        ?.cast<Map<String, dynamic>>()
        .firstOrNull;
    return OrderDetail(
      id: summary.id,
      orderNumber: summary.orderNumber,
      status: summary.status,
      totalAmount: summary.totalAmount,
      createdAt: summary.createdAt,
      restaurantName: summary.restaurantName,
      items: (json['items'] as List<dynamic>)
          .map((e) => OrderItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      deliveryFee: (json['deliveryFee'] as num).toDouble(),
      subtotal: (json['subtotal'] as num).toDouble(),
      deliveryAddress: json['deliveryAddress'] as String,
      checkoutUrl: latestIntent?['approvedUrl'] as String?,
      paymentInitiatedAt: latestIntent?['createdAt'] != null
          ? DateTime.parse(latestIntent!['createdAt'] as String)
          : null,
    );
  }
}

class OrderItem {
  final String name;
  final int quantity;
  final double unitPrice;
  final double totalPrice;

  const OrderItem({
    required this.name,
    required this.quantity,
    required this.unitPrice,
    required this.totalPrice,
  });

  factory OrderItem.fromJson(Map<String, dynamic> json) => OrderItem(
        name: json['name'] as String,
        quantity: json['quantity'] as int,
        unitPrice: (json['unitPrice'] as num).toDouble(),
        totalPrice: (json['totalPrice'] as num).toDouble(),
      );
}
