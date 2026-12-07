enum SubscriptionFrequency { weekly, monthly, quarterly, yearly }

enum SubscriptionStatus { active, trial, paused, cancelled }

class Subscription {
  final String id;
  final String name;
  final double price;
  final String currency;
  final SubscriptionFrequency frequency;
  final SubscriptionStatus status;
  final DateTime startDate;
  final String? plan;
  final String? category;

  const Subscription({
    required this.id,
    required this.name,
    required this.price,
    this.currency = 'USD',
    required this.frequency,
    required this.status,
    required this.startDate,
    this.plan,
    this.category,
  });
}
