class Restaurant {
  final String id;
  final String name;
  final String address;
  final String phone;
  final bool isOpen;
  final double commissionRate;

  const Restaurant({
    required this.id,
    required this.name,
    required this.address,
    required this.phone,
    required this.isOpen,
    required this.commissionRate,
  });

  factory Restaurant.fromJson(Map<String, dynamic> json) => Restaurant(
        id: json['id'] as String,
        name: json['name'] as String,
        address: json['address'] as String,
        phone: json['phone'] as String,
        isOpen: json['isOpen'] as bool? ?? true,
        commissionRate: (json['commissionRate'] as num?)?.toDouble() ?? 0.08,
      );
}

class MenuItem {
  final String id;
  final String name;
  final String? description;
  final double price;
  final bool isAvailable;

  const MenuItem({
    required this.id,
    required this.name,
    this.description,
    required this.price,
    required this.isAvailable,
  });

  factory MenuItem.fromJson(Map<String, dynamic> json) => MenuItem(
        id: json['id'] as String,
        name: json['name'] as String,
        description: json['description'] as String?,
        price: (json['price'] as num).toDouble(),
        isAvailable: json['isAvailable'] as bool? ?? true,
      );
}

class MenuCategory {
  final String id;
  final String name;
  final List<MenuItem> menuItems;

  const MenuCategory({
    required this.id,
    required this.name,
    required this.menuItems,
  });

  factory MenuCategory.fromJson(Map<String, dynamic> json) => MenuCategory(
        id: json['id'] as String,
        name: json['name'] as String,
        menuItems: (json['menuItems'] as List<dynamic>? ?? [])
            .map((e) => MenuItem.fromJson(e as Map<String, dynamic>))
            .toList(),
      );
}
